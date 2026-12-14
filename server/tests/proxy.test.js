import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Jimp, JimpMime } from 'jimp';
import ExcelJS from 'exceljs';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import { setCustomVisionHandler } from '../src/services/receiptAiService.js';
import { onRequest, validateBackendUrl } from '../../client/functions/api/[[path]].js';

function createProxiedClient(proxyEnv) {
  const cookies = new Map();
  let csrfToken = '';
  let nextCalled = false;

  async function request(pathname, options = {}) {
    nextCalled = false;
    const method = (options.method || 'GET').toUpperCase();
    const isBinary = Buffer.isBuffer(options.body);
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers = new Headers();

    if (!isBinary && !isFormData && !['GET', 'HEAD'].includes(method)) {
      headers.set('Content-Type', 'application/json');
    }

    if (options.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        headers.set(k, v);
      }
    }

    if (cookies.size > 0) {
      headers.set(
        'Cookie',
        Array.from(cookies.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ')
      );
    }

    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !options.skipCsrf) {
      headers.set('X-CSRF-Token', csrfToken);
    }

    const reqInit = {
      method,
      headers,
      ...(method !== 'GET' && method !== 'HEAD' && options.body !== undefined
        ? { body: options.body }
        : {}),
    };

    const req = new Request(`https://app.example.pages.dev${pathname}`, reqInit);
    const res = await onRequest({
      request: req,
      env: proxyEnv,
      next: async () => {
        nextCalled = true;
        return new Response('SPA_FALLBACK_NEXT', { status: 200 });
      },
    });

    const rawSetCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const rawCookie of rawSetCookies) {
      assert.ok(!/\bdomain=/i.test(rawCookie), `Proxy should strip upstream Domain attribute: ${rawCookie}`);
      const [pair] = rawCookie.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const value = pair.slice(eqIdx + 1).trim();
        if (!value || rawCookie.toLowerCase().includes('expires=thu, 01 jan 1970')) {
          cookies.delete(name);
        } else {
          cookies.set(name, value);
        }
      }
    }

    const contentType = res.headers.get('content-type') || '';
    const body = contentType.includes('application/json')
      ? await res.json().catch(() => null)
      : Buffer.from(await res.arrayBuffer());

    if (body && !Buffer.isBuffer(body) && body.csrfToken) {
      csrfToken = body.csrfToken;
    }

    return { status: res.status, headers: res.headers, body, nextCalled };
  }

  return {
    request,
    clearCsrf() {
      csrfToken = '';
    },
  };
}

test('Cloudflare Pages Functions BACKEND_URL validation enforces HTTPS in production and blocks unsafe targets', () => {
  assert.equal(validateBackendUrl('', {}).valid, false);
  assert.equal(validateBackendUrl('not-a-url', {}).valid, false);
  assert.equal(validateBackendUrl('http://api.onrender.com', {}).valid, false);
  assert.equal(validateBackendUrl('https://user:pass@api.onrender.com', {}).valid, false);
  assert.equal(validateBackendUrl('https://api.onrender.com/subpath', {}).valid, false);
  assert.equal(validateBackendUrl('https://api.onrender.com?x=1', {}).valid, false);
  assert.equal(validateBackendUrl('https://169.254.169.254', {}).valid, false);
  assert.equal(validateBackendUrl('https://127.0.0.1:3000', {}).valid, false);
  assert.equal(validateBackendUrl('http://127.0.0.1:3000', {}).valid, false);

  const prodOk = validateBackendUrl('https://expenser-backend.onrender.com/', {});
  assert.equal(prodOk.valid, true);
  assert.equal(prodOk.origin, 'https://expenser-backend.onrender.com');

  const localOk = validateBackendUrl('http://127.0.0.1:3000', { ALLOW_LOCAL_HTTP_BACKEND: 'true' });
  assert.equal(localOk.valid, true);
  assert.equal(localOk.origin, 'http://127.0.0.1:3000');
});

test('Cloudflare Pages Functions proxy forwards JSON, auth cookies, CSRF, multipart scanner upload, previews, reports, errors & non-API routes', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-proxy-test-'));
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = path.join(tmpDir, 'receipts');
  initDatabase(path.join(tmpDir, 'proxy.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  // Auxiliary mock upstream to verify 504 timeout, Set-Cookie Domain stripping & binary backup stream
  const auxServer = await new Promise((resolve) => {
    const instance = http.createServer(async (req, res) => {
      if (req.url === '/api/slow') {
        await new Promise((r) => setTimeout(r, 350));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      if (req.url === '/api/backup/download/test.db') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="test.db"',
          'Set-Cookie': 'pfm.sid=abc123; Path=/; Domain=evil.onrender.com; HttpOnly; SameSite=Lax',
        });
        res.end(Buffer.from('SQLite format 3\0testbackupbytes'));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    instance.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomVisionHandler(null);
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => auxServer.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) {
      delete process.env.RECEIPTS_DIR;
    } else {
      process.env.RECEIPTS_DIR = prevReceiptsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const proxyEnv = {
    BACKEND_URL: `http://127.0.0.1:${port}`,
    ALLOW_LOCAL_HTTP_BACKEND: 'true',
  };
  const client = createProxiedClient(proxyEnv);

  // 1. Non-API routes pass cleanly through context.next() without proxy interception
  const spaRoute = await client.request('/dashboard');
  assert.equal(spaRoute.nextCalled, true);
  const assetRoute = await client.request('/assets/index.js');
  assert.equal(assetRoute.nextCalled, true);

  // 2. Normal JSON health & auth status (sets CSRF token)
  const health = await client.request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const statusRes = await client.request('/api/auth/status');
  assert.equal(statusRes.status, 200);
  assert.ok(statusRes.body.csrfToken);

  // 3. CSRF rejection when mutating without CSRF token
  const csrfFail = await client.request('/api/auth/register', {
    method: 'POST',
    skipCsrf: true,
    body: JSON.stringify({ name: 'NoCsrf', email: 'nocsrf@example.com', password: 'Password#123' }),
  });
  assert.equal(csrfFail.status, 403);

  // 4. Registration, logout, explicit login & authenticated cookie persistence across proxy requests
  const regRes = await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Proxy User', email: 'proxy@example.com', password: 'Password#123' }),
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.user.email, 'proxy@example.com');

  const logoutRes = await client.request('/api/auth/logout', { method: 'POST' });
  assert.equal(logoutRes.status, 200);
  client.clearCsrf();
  await client.request('/api/auth/status');

  const loginRes = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'proxy@example.com', password: 'Password#123' }),
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.user.email, 'proxy@example.com');

  const meRes = await client.request('/api/auth/me');
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, 'proxy@example.com');

  const summaryRes = await client.request('/api/dashboard/summary?preset=this_month');
  assert.equal(summaryRes.status, 200);

  // 5. Multipart scanner upload + receipt preview binary streaming
  setCustomVisionHandler(async () => ({
    documentType: 'UPI_TRANSACTION',
    transactionType: 'EXPENSE',
    paymentStatus: 'SUCCESS',
    merchant: 'Proxy Cafe',
    description: 'Proxy Coffee',
    amount: 180,
    currency: 'INR',
    currencySymbol: '₹',
    date: '2026-12-12',
    time: '10:00',
    category: 'Food',
    paymentMethod: 'UPI',
    referenceNumber: 'PRX9988',
    items: [],
    confidence: 0.96,
    uncertainFields: [],
  }));

  const img = new Jimp({ width: 180, height: 80, color: 0xffffffff });
  const pngBytes = await img.getBuffer(JimpMime.png);
  const form = new FormData();
  form.append('receipt', new Blob([pngBytes], { type: 'image/png' }), 'proxy_receipt.png');
  form.append('hint', 'upi');

  const scanRes = await client.request('/api/scanner/analyze?target=https://evil.example', {
    method: 'POST',
    headers: { 'X-Forwarded-Host': 'evil.example' },
    body: form,
  });
  assert.equal(scanRes.status, 201);
  assert.equal(scanRes.body.data.extraction.amount, 180);

  const docId = scanRes.body.data.document.id;
  const previewRes = await client.request(`/api/scanner/documents/${docId}/preview`);
  assert.equal(previewRes.status, 200);
  assert.ok(previewRes.headers.get('content-type').includes('image/png'));
  assert.equal(previewRes.body.subarray(0, 4).toString('hex'), '89504e47');

  // 6. PDF & Excel binary downloads through proxy with intact headers and file magic bytes
  const pdfRes = await client.request('/api/reports/pdf');
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.headers.get('content-disposition')?.includes('attachment'));
  assert.equal(pdfRes.body.subarray(0, 5).toString('ascii'), '%PDF-');

  const excelRes = await client.request('/api/reports/excel');
  assert.equal(excelRes.status, 200);
  assert.ok(excelRes.headers.get('content-disposition')?.includes('attachment'));
  assert.equal(excelRes.body.subarray(0, 2).toString('ascii'), 'PK');

  // 7. Backup binary stream & upstream Set-Cookie Domain stripping
  const auxClient = createProxiedClient({
    BACKEND_URL: `http://127.0.0.1:${auxServer.address().port}`,
    ALLOW_LOCAL_HTTP_BACKEND: 'true',
    PROXY_TIMEOUT_MS: '120',
  });
  const backupDownload = await auxClient.request('/api/backup/download/test.db');
  assert.equal(backupDownload.status, 200);
  assert.ok(backupDownload.headers.get('content-disposition')?.includes('test.db'));
  assert.equal(backupDownload.body.subarray(0, 15).toString('ascii'), 'SQLite format 3');

  // 8. Timeout -> 504 GATEWAY_TIMEOUT
  const timeoutRes = await auxClient.request('/api/slow');
  assert.equal(timeoutRes.status, 504);
  assert.equal(timeoutRes.body.error.code, 'GATEWAY_TIMEOUT');

  // 9. Misconfigured or offline backend -> clean 502 without leaking upstream details
  const badConfigClient = createProxiedClient({ BACKEND_URL: 'http://insecure.example.com' });
  const misconfigRes = await badConfigClient.request('/api/health');
  assert.equal(misconfigRes.status, 502);
  assert.equal(misconfigRes.body.error.code, 'PROXY_MISCONFIGURED');

  const closedPort = 65431;
  const offlineClient = createProxiedClient({
    BACKEND_URL: `http://127.0.0.1:${closedPort}`,
    ALLOW_LOCAL_HTTP_BACKEND: 'true',
  });
  const offlineRes = await offlineClient.request('/api/health');
  assert.equal(offlineRes.status, 502);
  assert.equal(offlineRes.body.error.code, 'BAD_GATEWAY');
  assert.ok(!JSON.stringify(offlineRes.body).includes(String(closedPort)));
});

test('Group L reports: PDF & Excel binary integrity, INR formatting, monthly/custom filtering, totals & Content-Disposition via Pages proxy', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-l-'));
  initDatabase(path.join(tmpDir, 'reports.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const client = createProxiedClient({
    BACKEND_URL: `http://127.0.0.1:${port}`,
    ALLOW_LOCAL_HTTP_BACKEND: 'true',
  });

  await client.request('/api/auth/status');
  await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Report Tester', email: 'repl@example.com', password: 'Password#123' }),
  });

  const cats = (await client.request('/api/categories')).body.data;
  const salaryCat = cats.find((c) => c.name === 'Salary');
  const foodCat = cats.find((c) => c.name === 'Food');

  // Seed deterministic records in two distinct date windows: 2026-10 vs 2026-11
  for (const tx of [
    { type: 'income', amountPaise: 5000000, categoryId: salaryCat.id, description: 'Nov Salary', paymentMethod: 'Bank transfer', transactionDate: '2026-11-05' },
    { type: 'expense', amountPaise: 125050, categoryId: foodCat.id, description: 'Nov Grocery', paymentMethod: 'UPI', transactionDate: '2026-11-12' },
    { type: 'income', amountPaise: 1000000, categoryId: salaryCat.id, description: 'Oct Bonus', paymentMethod: 'Bank transfer', transactionDate: '2026-10-15' },
  ]) {
    const res = await client.request('/api/transactions', { method: 'POST', body: JSON.stringify(tx) });
    assert.equal(res.status, 201);
  }

  // Custom date range strictly isolates November transactions (₹50,000 income, ₹1,250.50 expense)
  const customExcel = await client.request('/api/reports/excel?preset=custom&startDate=2026-11-01&endDate=2026-11-30');
  assert.equal(customExcel.status, 200);
  const excelCd = customExcel.headers.get('content-disposition') || '';
  assert.match(excelCd, /attachment; filename="personal-finance-custom-2026-11-01\.xlsx"/);
  assert.equal(customExcel.body.subarray(0, 2).toString('ascii'), 'PK');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(customExcel.body);
  const incomeSheet = wb.getWorksheet('Income Records');
  const expenseSheet = wb.getWorksheet('Expense Records');
  const summarySheet = wb.getWorksheet('Savings Summary');
  assert.ok(incomeSheet && expenseSheet && summarySheet);

  const summaryByMetric = new Map();
  summarySheet.eachRow((row) => {
    const label = String(row.getCell(1).value || '').trim();
    if (label) {
      summaryByMetric.set(label, row.getCell(2));
    }
  });

  // Verify currency formatting & filtered totals
  assert.equal(summaryByMetric.get('Date Range')?.value, '2026-11-01 to 2026-11-30');
  assert.equal(summaryByMetric.get('Total Income')?.numFmt, '"₹"#,##0.00');
  assert.equal(summaryByMetric.get('Total Income')?.value, 50000);
  assert.equal(summaryByMetric.get('Total Expenses')?.numFmt, '"₹"#,##0.00');
  assert.equal(summaryByMetric.get('Total Expenses')?.value, 1250.5);
  assert.equal(summaryByMetric.get('Net Savings')?.value, 48749.5);
  assert.equal(incomeSheet.getRow(incomeSheet.rowCount).getCell(5).numFmt, '"₹"#,##0.00');
  assert.equal(incomeSheet.getRow(incomeSheet.rowCount).getCell(5).value, 50000);
  assert.equal(expenseSheet.getRow(expenseSheet.rowCount).getCell(5).value, 1250.5);

  // PDF generation across monthly & custom scopes streams cleanly via proxy with %%EOF
  for (const [qs, expectedFilePrefix] of [
    ['preset=this_month', 'personal-finance-this_month-'],
    ['preset=previous_month', 'personal-finance-previous_month-'],
    ['preset=custom&startDate=2026-11-01&endDate=2026-11-30', 'personal-finance-custom-2026-11-01'],
  ]) {
    const pdfRes = await client.request(`/api/reports/pdf?${qs}`);
    assert.equal(pdfRes.status, 200);
    const pdfCd = pdfRes.headers.get('content-disposition') || '';
    assert.ok(pdfCd.includes(`filename="${expectedFilePrefix}`), `Unexpected filename header: ${pdfCd}`);
    assert.ok(pdfCd.includes('.pdf"'));
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(pdfRes.body.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(pdfRes.body.subarray(-32).toString('ascii').includes('%%EOF'));
  }
});
