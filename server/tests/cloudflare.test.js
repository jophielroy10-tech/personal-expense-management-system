import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';

function createProxiedClient(baseUrl, defaultHeaders = {}) {
  const cookies = new Map();
  let csrfToken = '';

  async function request(endpoint, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = {
      'Content-Type': 'application/json',
      ...defaultHeaders,
      ...options.headers,
    };

    if (cookies.size > 0) {
      headers.Cookie = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }

    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      method,
      headers,
    });

    const rawSetCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const rawCookie of rawSetCookies) {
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
      : await res.arrayBuffer();

    if (body && typeof body === 'object' && !(body instanceof ArrayBuffer) && body.csrfToken) {
      csrfToken = body.csrfToken;
    }

    return {
      status: res.status,
      headers: res.headers,
      setCookies: rawSetCookies,
      body,
    };
  }

  return {
    request,
    hasCookie: (name) => cookies.has(name),
  };
}

test('Cloudflare compatibility: CORS policy, HTTPS-aware session cookies, and full API flow', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-cf-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  initDatabase(dbPath, { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tunnelOrigin = 'https://sample-finance-tunnel.trycloudflare.com';

  // 1. CORS allows localhost/127.0.0.1 + dynamic trycloudflare.com without wildcards
  for (const allowedOrigin of [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://localhost:3000',
    tunnelOrigin,
  ]) {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: allowedOrigin },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), allowedOrigin);
    assert.notEqual(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  }

  // Reject untrusted external origin with 403 CORS_ORIGIN_DENIED
  const blockedCorsRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://untrusted-site.example.com' },
  });
  assert.equal(blockedCorsRes.status, 403);
  const blockedCorsJson = await blockedCorsRes.json();
  assert.equal(blockedCorsJson.error?.code, 'CORS_ORIGIN_DENIED');

  // CSP keeps protection while omitting upgrade-insecure-requests for local HTTP
  const cspHeader = (await fetch(`${baseUrl}/api/health`)).headers.get('content-security-policy') || '';
  assert.ok(cspHeader.includes("default-src 'self'"));
  assert.ok(!cspHeader.includes('upgrade-insecure-requests'));

  // 2. Local plain HTTP sets session cookie WITHOUT Secure flag
  const localHttpRes = await fetch(`${baseUrl}/api/auth/status`, {
    headers: { Origin: 'http://127.0.0.1:5173' },
  });
  assert.equal(localHttpRes.status, 200);
  const localCookies = localHttpRes.headers.getSetCookie();
  assert.ok(localCookies.length > 0);
  assert.ok(localCookies[0].includes('HttpOnly'));
  assert.ok(localCookies[0].includes('SameSite=Lax'));
  assert.ok(!localCookies[0].includes('Secure'));

  // 3. Simulated Cloudflare HTTPS client (X-Forwarded-Proto: https) sets Secure cookie and runs full flow
  const cfClient = createProxiedClient(baseUrl, {
    Origin: tunnelOrigin,
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': 'sample-finance-tunnel.trycloudflare.com',
  });

  const healthRes = await cfClient.request('/api/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.database, 'connected');

  const statusRes = await cfClient.request('/api/auth/status');
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.setupRequired, true);
  assert.ok(statusRes.setCookies[0].includes('Secure'), 'Expected Secure attribute over HTTPS proxy');

  const setupRes = await cfClient.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Tunnel User',
      email: 'tunnel@example.com',
      password: 'StrongPassword#2026',
      monthlyBudgetLimit: 25000,
    }),
  });
  assert.equal(setupRes.status, 201);
  assert.ok(setupRes.setCookies.some((c) => c.includes('Secure') && c.includes('HttpOnly')));

  // Session persists across requests
  const meRes = await cfClient.request('/api/auth/me');
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, 'tunnel@example.com');

  // Logout clears cookie with Secure flag and invalidates /me
  const logoutRes = await cfClient.request('/api/auth/logout', { method: 'POST' });
  assert.equal(logoutRes.status, 200);
  assert.ok(logoutRes.setCookies.some((c) => c.includes('Secure')));
  const meAfterLogout = await cfClient.request('/api/auth/me');
  assert.equal(meAfterLogout.status, 401);

  // Re-login through Cloudflare HTTPS proxy
  await cfClient.request('/api/auth/status');
  const loginRes = await cfClient.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'tunnel@example.com',
      password: 'StrongPassword#2026',
    }),
  });
  assert.equal(loginRes.status, 200);

  // Core endpoints over proxied tunnel session
  const catsRes = await cfClient.request('/api/categories');
  assert.equal(catsRes.status, 200);
  const foodCat = catsRes.body.data.find((c) => c.type === 'expense');
  const salaryCat = catsRes.body.data.find((c) => c.type === 'income');
  assert.ok(foodCat && salaryCat);

  const today = new Date().toISOString().slice(0, 10);
  const monthKey = today.slice(0, 7);

  const incomeTx = await cfClient.request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 5000000,
      categoryId: salaryCat.id,
      description: 'Monthly salary',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  assert.equal(incomeTx.status, 201);

  const expenseTx = await cfClient.request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 120000,
      categoryId: foodCat.id,
      description: 'Groceries',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  assert.equal(expenseTx.status, 201);

  const dashRes = await cfClient.request('/api/dashboard/summary');
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.body.data.summary.totalIncomePaise, 5000000);
  assert.equal(dashRes.body.data.summary.totalExpensesPaise, 120000);

  const monthlyAnalytics = await cfClient.request('/api/analytics/monthly');
  const categoryAnalytics = await cfClient.request('/api/analytics/categories');
  assert.equal(monthlyAnalytics.status, 200);
  assert.equal(categoryAnalytics.status, 200);

  const budgetCreate = await cfClient.request('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: monthKey,
      limitPaise: 600000,
    }),
  });
  assert.equal(budgetCreate.status, 201);
  assert.equal((await cfClient.request('/api/budgets')).status, 200);

  const goalCreate = await cfClient.request('/api/goals', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Emergency Reserve',
      targetAmountPaise: 10000000,
      targetDate: `${Number(today.slice(0, 4)) + 1}-12-31`,
      description: 'Backup savings',
    }),
  });
  assert.equal(goalCreate.status, 201);
  assert.equal((await cfClient.request('/api/goals')).status, 200);

  const pdfRes = await cfClient.request('/api/reports/pdf?preset=this_month');
  assert.equal(pdfRes.status, 200);
  assert.ok(Buffer.from(pdfRes.body).toString('utf8', 0, 4) === '%PDF');

  const aiStatusRes = await cfClient.request('/api/ai/status');
  const aiAdvisorRes = await cfClient.request('/api/ai/advisor');
  assert.equal(aiStatusRes.status, 200);
  assert.equal(aiAdvisorRes.status, 200);
});

test('Multi-user registration: friends can create isolated accounts through Cloudflare while backup access stays owner-only', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-multiuser-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  initDatabase(dbPath, { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const today = new Date().toISOString().slice(0, 10);

  const owner = createProxiedClient(baseUrl, { Origin: 'http://127.0.0.1:5173' });
  const friend1 = createProxiedClient(baseUrl, {
    Origin: 'https://friend-share.trycloudflare.com',
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': 'friend-share.trycloudflare.com',
  });
  const friend2 = createProxiedClient(baseUrl, {
    Origin: 'https://friend-share.trycloudflare.com',
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': 'friend-share.trycloudflare.com',
  });

  // 1. Primary owner registers/sets up first account
  await owner.request('/api/auth/status');
  const ownerSetup = await owner.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Host Owner',
      email: 'owner@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(ownerSetup.status, 201);
  assert.equal(ownerSetup.body.user.isOwner, true);

  // 2. Friend 1 creates a new account via /api/auth/register over Cloudflare
  const f1Status = await friend1.request('/api/auth/status');
  assert.equal(f1Status.status, 200);
  assert.equal(f1Status.body.setupRequired, false);
  assert.equal(f1Status.body.allowRegistration, true);

  const f1Reg = await friend1.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Friend One',
      email: 'friend1@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(f1Reg.status, 201);
  assert.equal(f1Reg.body.user.email, 'friend1@example.com');
  assert.equal(f1Reg.body.user.isOwner, false);
  assert.ok(f1Reg.setCookies.some((c) => c.includes('Secure') && c.includes('HttpOnly')));

  // Duplicate email registration is blocked cleanly with 409
  await friend2.request('/api/auth/status');
  const dupReg = await friend2.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Duplicate Friend',
      email: 'FRIEND1@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(dupReg.status, 409);
  assert.equal(dupReg.body.error?.code, 'EMAIL_ALREADY_EXISTS');

  // 3. Friend 2 registers with another email
  const f2Reg = await friend2.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Friend Two',
      email: 'friend2@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(f2Reg.status, 201);
  assert.equal(f2Reg.body.user.isOwner, false);

  // 4. Every new user gets their own 14 default INR categories
  const ownerCats = (await owner.request('/api/categories')).body.data;
  const f1Cats = (await friend1.request('/api/categories')).body.data;
  const f2Cats = (await friend2.request('/api/categories')).body.data;
  assert.equal(ownerCats.length, 14);
  assert.equal(f1Cats.length, 14);
  assert.equal(f2Cats.length, 14);

  // 5. Add distinct transactions & verify zero cross-user data leakage
  const ownerIncomeCat = ownerCats.find((c) => c.type === 'income');
  const f1ExpenseCat = f1Cats.find((c) => c.type === 'expense');

  const ownerTx = await owner.request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 9000000,
      categoryId: ownerIncomeCat.id,
      description: 'Owner confidential income',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  assert.equal(ownerTx.status, 201);

  const f1Tx = await friend1.request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 250000,
      categoryId: f1ExpenseCat.id,
      description: 'Friend 1 dinner',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  assert.equal(f1Tx.status, 201);

  const ownerDash = await owner.request('/api/dashboard/summary');
  const f1Dash = await friend1.request('/api/dashboard/summary');
  const f2Dash = await friend2.request('/api/dashboard/summary');

  assert.equal(ownerDash.body.data.summary.totalIncomePaise, 9000000);
  assert.equal(ownerDash.body.data.summary.totalExpensesPaise, 0);
  assert.equal(f1Dash.body.data.summary.totalIncomePaise, 0);
  assert.equal(f1Dash.body.data.summary.totalExpensesPaise, 250000);
  assert.equal(f2Dash.body.data.summary.totalIncomePaise, 0);
  assert.equal(f2Dash.body.data.summary.totalExpensesPaise, 0);

  // Friend 1 cannot read or delete Owner's transaction ID
  const f1TxList = await friend1.request('/api/transactions');
  assert.equal(f1TxList.body.data.items.length, 1);
  assert.equal(f1TxList.body.data.items[0].description, 'Friend 1 dinner');

  const f1DeleteOwnerTx = await friend1.request(`/api/transactions/${ownerTx.body.data.id}`, {
    method: 'DELETE',
  });
  assert.equal(f1DeleteOwnerTx.status, 404);

  // 6. Full SQLite backup/restore endpoints allow owner and block secondary users
  assert.equal((await owner.request('/api/backup')).status, 200);
  const f1BackupList = await friend1.request('/api/backup');
  assert.equal(f1BackupList.status, 403);
  assert.equal(f1BackupList.body.error?.code, 'OWNER_ONLY_ACTION');
});

test('Group I CORS & security: production disables Quick Tunnel by default, rejects wildcards/untrusted origins, and exposes Content-Disposition', async (t) => {
  const testSecret = 'test_only_random_secret_value_at_least_32_chars_long_12345';
  const prodOrigin = 'https://finance.example.pages.dev';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-i-'));
  const prodDb = path.join(tmpDir, 'prod-cors.db');

  // 1. Validate production startup rejects missing CLIENT_ORIGIN or wildcard ALLOWED_ORIGINS
  for (const badEnv of [
    { CLIENT_ORIGIN: '' },
    { CLIENT_ORIGIN: 'not-a-url' },
    { CLIENT_ORIGIN: prodOrigin, ALLOWED_ORIGINS: '*' },
    { CLIENT_ORIGIN: prodOrigin, ALLOWED_ORIGINS: 'ftp://bad.example.com' },
  ]) {
    const check = spawnSync(process.execPath, ['--input-type=module', '-e', "import './src/config/env.js';"], {
      cwd: 'd:/expenser/server',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SESSION_SECRET: testSecret,
        SUPERADMIN_PASSWORD: 'TestOnly#SuperAdmin!2026',
        ...badEnv,
      },
      encoding: 'utf8',
    });
    assert.notEqual(check.status, 0, `Expected invalid origin rejection for ${JSON.stringify(badEnv)}`);
  }

  // 2. Spawn an ephemeral production Express instance cleanly without Quick Tunnel opt-in
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { initDatabase, closeDatabase } from './src/config/database.js'; import app from './src/app.js'; initDatabase(); const s = app.listen(0, '127.0.0.1', () => console.log('PORT=' + s.address().port)); process.on('SIGTERM', () => { s.close(() => { closeDatabase(); process.exit(0); }); });",
    ],
    {
      cwd: 'd:/expenser/server',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '3199',
        DB_PATH: prodDb,
        SESSION_SECRET: testSecret,
        CLIENT_ORIGIN: prodOrigin,
        ALLOWED_ORIGINS: 'https://custom-app.example.com/',
        ALLOW_CLOUDFLARE_QUICK_TUNNEL: '',
        COOKIE_SECURE: 'false',
        SUPERADMIN_PASSWORD: 'TestOnly#SuperAdmin!2026',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  t.after(async () => {
    if (child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill();
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const baseUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`Timed out starting Group I prod server: ${buf}`)), 8000);
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/PORT=(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${m[1]}`);
      }
    });
    child.stderr.on('data', (chunk) => {
      buf += chunk.toString();
    });
    child.on('exit', (code) => {
      if (!buf.includes('PORT=')) {
        clearTimeout(timer);
        reject(new Error(`Group I child exited (${code}): ${buf}`));
      }
    });
  });

  // Allowed production frontend & normalized ALLOWED_ORIGINS pass cleanly
  for (const goodOrigin of [prodOrigin, 'https://custom-app.example.com']) {
    const okRes = await fetch(`${baseUrl}/api/health`, { headers: { Origin: goodOrigin } });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('access-control-allow-origin'), goodOrigin);
    assert.equal(okRes.headers.get('access-control-allow-credentials'), 'true');
    assert.ok(okRes.headers.get('access-control-expose-headers')?.toLowerCase().includes('content-disposition'));
  }

  // Unapproved origin, dev localhost origin, AND arbitrary trycloudflare.com tunnel are blocked in production
  for (const blockedOrigin of [
    'https://attacker.example.com',
    'https://random-tunnel.trycloudflare.com',
    'http://127.0.0.1:5173',
  ]) {
    const deniedRes = await fetch(`${baseUrl}/api/health`, { headers: { Origin: blockedOrigin } });
    assert.equal(deniedRes.status, 403, `Expected 403 for ${blockedOrigin} in production`);
    const deniedJson = await deniedRes.json();
    assert.equal(deniedJson.error?.code, 'CORS_ORIGIN_DENIED');
  }

  // OPTIONS preflight allows required headers and exposes Content-Disposition
  const preflight = await fetch(`${baseUrl}/api/scanner/analyze`, {
    method: 'OPTIONS',
    headers: {
      Origin: prodOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Content-Type, X-CSRF-Token, X-Filename, X-Scan-Hint',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), prodOrigin);
  const allowHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
  assert.ok(allowHeaders.includes('x-csrf-token'));
  assert.ok(allowHeaders.includes('x-filename'));
  assert.ok(allowHeaders.includes('x-scan-hint'));

  // Authenticated PDF & Excel download with allowed Origin preserves Content-Disposition exposure
  const prodClient = createProxiedClient(baseUrl, { Origin: prodOrigin });
  await prodClient.request('/api/auth/status');
  const regRes = await prodClient.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Cors User', email: 'cors@example.com', password: 'StrongPassword#2026' }),
  });
  assert.equal(regRes.status, 201);

  const pdfRes = await prodClient.request('/api/reports/pdf');
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('access-control-allow-origin'), prodOrigin);
  assert.ok(pdfRes.headers.get('content-disposition')?.includes('attachment'));

  const excelRes = await prodClient.request('/api/reports/excel');
  assert.equal(excelRes.status, 200);
  assert.equal(excelRes.headers.get('access-control-allow-origin'), prodOrigin);
  assert.ok(excelRes.headers.get('content-disposition')?.includes('attachment'));
});
