import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import { parseFinancialDocumentText, parseMoneyNumber, setCustomOcrHandler, setPortableOcrOnlyModeForTest } from '../src/services/ocrService.js';
import { setCustomVisionHandler } from '../src/services/receiptAiService.js';
import { getReceiptsStorageDirectory } from '../src/services/scannerService.js';

const execFileAsync = promisify(execFile);

function createClient(baseUrl) {
  const cookies = new Map();
  let csrfToken = '';

  async function request(endpoint, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const isBinary = Buffer.isBuffer(options.body);
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers = {
      ...(isBinary || isFormData ? {} : { 'Content-Type': 'application/json' }),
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
      : Buffer.from(await res.arrayBuffer());

    if (body && !Buffer.isBuffer(body) && body.csrfToken) {
      csrfToken = body.csrfToken;
    }

    return { status: res.status, headers: res.headers, body };
  }

  return { request };
}

async function generateTestPngFixture(outPath, lines, options = {}) {
  const {
    fontName = 'Segoe UI',
    fontSize = 22,
    width = 800,
    height = 460,
    darkMode = false,
    blurScale = 1,
  } = options;
  const textB64 = Buffer.from(lines.join('\n'), 'utf8').toString('base64');
  const scriptPath = `${outPath}.ps1`;
  const script = `
    param($out, $b64, $fName, $fSize, $w, $h, $isDark, $blur)
    $txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
    Add-Type -AssemblyName System.Drawing
    $bmp = New-Object System.Drawing.Bitmap ([int]$w), ([int]$h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    if ($isDark -eq '1') {
      $g.Clear([System.Drawing.Color]::FromArgb(20, 22, 28))
      $brush = [System.Drawing.Brushes]::White
    } else {
      $g.Clear([System.Drawing.Color]::White)
      $brush = [System.Drawing.Brushes]::Black
    }
    if ($txt -ne '') {
      $font = New-Object System.Drawing.Font($fName, ([single]$fSize))
      $g.DrawString($txt, $font, $brush, 28, 28)
      $font.Dispose()
    }
    if ([double]$blur -gt 1.0) {
      $sw = [Math]::Max(60, [int][Math]::Round(([int]$w) / [double]$blur))
      $sh = [Math]::Max(40, [int][Math]::Round(([int]$h) / [double]$blur))
      $small = New-Object System.Drawing.Bitmap $sw, $sh
      $gs = [System.Drawing.Graphics]::FromImage($small)
      $gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
      $gs.DrawImage($bmp, 0, 0, $sw, $sh)
      $gs.Dispose()
      $blurred = New-Object System.Drawing.Bitmap ([int]$w), ([int]$h)
      $gb = [System.Drawing.Graphics]::FromImage($blurred)
      $gb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
      $gb.DrawImage($small, 0, 0, ([int]$w), ([int]$h))
      $blurred.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
      $gb.Dispose()
      $blurred.Dispose()
      $small.Dispose()
    } else {
      $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    }
    $g.Dispose()
    $bmp.Dispose()
  `;
  fs.writeFileSync(scriptPath, script, 'utf8');
  try {
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      scriptPath,
      outPath,
      textB64,
      fontName,
      String(fontSize),
      String(width),
      String(height),
      darkMode ? '1' : '0',
      String(blurScale),
    ]);
  } finally {
    if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
  }
  return fs.readFileSync(outPath);
}

function buildMinimalTextPdf(text) {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentStream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`,
    'latin1'
  );
}

test('Deterministic OCR financial parser handles printed receipts, handwritten unclear notes, UPI, bank alerts, failed/pending/refund/income, and credential redaction', () => {
  const sampleCategories = [
    { id: 1, name: 'Food', type: 'expense' },
    { id: 2, name: 'Transportation', type: 'expense' },
    { id: 3, name: 'Shopping', type: 'expense' },
    { id: 4, name: 'Bills', type: 'expense' },
    { id: 5, name: 'Healthcare', type: 'expense' },
    { id: 6, name: 'Other expenses', type: 'expense' },
  ];

  // 1. Printed shop receipt
  const shopReceipt = parseFinancialDocumentText(
    'TAX INVOICE\nApollo Store\nDate: 12/12/2026\nParacetamol - Rs 85\nVitamins - Rs 215\nGrand Total Rs 300',
    sampleCategories
  );
  assert.equal(shopReceipt.documentType, 'SHOP_BILL');
  assert.equal(shopReceipt.transactionType, 'EXPENSE');
  assert.equal(shopReceipt.amount, 300);
  assert.equal(shopReceipt.date, '2026-12-12');
  assert.equal(shopReceipt.items.length, 2);

  // 2. Handwritten unclear note
  const unclearNote = parseFinancialDocumentText(
    'Date: 12/12/2026\nMilk - Rs 4??\nBus approx ~30\nTotal - Rs 95',
    sampleCategories
  );
  assert.ok(unclearNote.uncertainFields.includes('items'));
  assert.ok(unclearNote.confidence < 0.75);

  // 3. Grocery receipt & Restaurant receipt
  const grocery = parseFinancialDocumentText(
    'Fresh Mart Supermarket\n12 Dec 2026\nRice - Rs 250\nMilk - Rs 50\nTotal - Rs 300',
    sampleCategories
  );
  assert.equal(grocery.documentType, 'GROCERY_BILL');
  assert.equal(grocery.category, 'Food');

  const restaurant = parseFinancialDocumentText(
    'Spice Garden Restaurant\nTable No 4\nPaneer Tikka - Rs 320\nCGST Rs 16\nTotal - Rs 336',
    sampleCategories
  );
  assert.equal(restaurant.documentType, 'RESTAURANT_BILL');
  assert.equal(restaurant.category, 'Food');

  // 4. Google Pay, PhonePe, Paytm, Bank & Sensitive redaction
  const gpay = parseFinancialDocumentText(
    'Google Pay\nPaid to Blue Tokai Coffee\nRs 280\nCompleted\nUPI Transaction ID: GPY99887766\n2026-12-12 18:30',
    sampleCategories
  );
  assert.equal(gpay.documentType, 'GPAY_SCREENSHOT');
  assert.equal(gpay.paymentStatus, 'SUCCESS');
  assert.equal(gpay.paymentMethod, 'UPI');
  assert.equal(gpay.referenceNumber, 'GPY99887766');
  assert.equal(gpay.time, '18:30');

  const phonepe = parseFinancialDocumentText(
    'PhonePe\nPayment Successful\nPaid to Metro Station\nRs 60\nTransaction ID: PHP1234567',
    sampleCategories
  );
  assert.equal(phonepe.documentType, 'PHONEPE_SCREENSHOT');
  assert.equal(phonepe.paymentStatus, 'SUCCESS');

  const paytm = parseFinancialDocumentText(
    'Paytm\nPaid Successfully\nPaid to Amazon Seller\nRs 1299\nOrder ID: PTM556677',
    sampleCategories
  );
  assert.equal(paytm.documentType, 'PAYTM_SCREENSHOT');
  assert.equal(paytm.referenceNumber, 'PTM556677');

  const bank = parseFinancialDocumentText(
    'HDFC Bank\nCard 4532 1100 2200 9876\nOTP: 482910\nDebited by Rs 1500\nPaid to Swiggy\nUTR NO: HDFC998811',
    sampleCategories
  );
  assert.equal(bank.documentType, 'BANK_TRANSACTION');
  assert.equal(bank.transactionType, 'EXPENSE');
  assert.ok(!bank.rawTextSummary.includes('482910'));
  assert.ok(!bank.rawTextSummary.includes('4532 1100 2200 9876'));

  // 5. Failed, Pending, Refund, Incoming payment screenshots
  const failed = parseFinancialDocumentText('Google Pay\nPaid to Cafe\nRs 500\nPayment Failed', sampleCategories);
  assert.equal(failed.paymentStatus, 'FAILED');

  const pending = parseFinancialDocumentText('PhonePe\nPaid to Store\nRs 400\nTransaction Pending', sampleCategories);
  assert.equal(pending.paymentStatus, 'PENDING');

  const refund = parseFinancialDocumentText('Amazon Order Refunded\nRefund of Rs 450 credited back', sampleCategories);
  assert.equal(refund.transactionType, 'REFUND');

  const incoming = parseFinancialDocumentText('Google Pay\nReceived from Rahul\nMoney received Rs 2500\nCompleted', sampleCategories);
  assert.equal(incoming.transactionType, 'INCOME');
});

test('INR symbol normalization, Indian comma formatting, distractors, and direction classification handle all realistic payment formats', () => {
  const sampleCategories = [
    { id: 1, name: 'Food', type: 'expense' },
    { id: 2, name: 'Shopping', type: 'expense' },
    { id: 3, name: 'Other expenses', type: 'expense' },
    { id: 4, name: 'Other income', type: 'income' },
  ];

  // All valid INR formats -> exact numeric amount + INR
  const formats = [
    ['Paid ₹1\nCompleted', 1],
    ['Paid ₹10\nCompleted', 10],
    ['Paid ₹ 100\nSuccessful', 100],
    ['Paid ₹1,000\nCompleted', 1000],
    ['Paid ₹1,250.50\nSuccessful', 1250.5],
    ['Total Amount ₹25,000', 25000],
    ['Paid ₹1,25,000.00\nCompleted', 125000],
    ['ABC Store\nRs. 500\nPaid', 500],
    ['Paid INR 100\nCompleted', 100],
    ['Total Amount 100 INR', 100],
    ['Tea Stall 100/-', 100],
    ['Paid ₹1,250.00\nSuccessful', 1250],
  ];

  for (const [text, expectedAmount] of formats) {
    const parsed = parseFinancialDocumentText(text, sampleCategories);
    assert.equal(parsed.amount, expectedAmount, `Failed amount parsing for: ${text}`);
    assert.equal(parsed.currency, 'INR', `Failed currency for: ${text}`);
    assert.equal(parsed.currencySymbol, '₹');
  }

  // Incoming payment with "From ..." + "Received ₹1" (must NOT classify as expense)
  const incomingRajesh = parseFinancialDocumentText(
    'Google Pay\nFrom Rajesh Roy\nReceived ₹1\nMoney received\nCompleted\n10 Nov 2026, 07:41 AM',
    sampleCategories
  );
  assert.equal(incomingRajesh.amount, 1);
  assert.equal(incomingRajesh.currency, 'INR');
  assert.equal(incomingRajesh.transactionType, 'INCOME');
  assert.equal(incomingRajesh.paymentStatus, 'SUCCESS');
  assert.equal(incomingRajesh.merchantOrSender, 'Rajesh Roy');
  assert.equal(incomingRajesh.date, '2026-11-10');
  assert.equal(incomingRajesh.time, '07:41');
  assert.ok(incomingRajesh.confidenceDetails.amount >= 0.9);
  assert.ok(incomingRajesh.confidenceDetails.currency >= 0.95);

  // Outgoing payment "Paid to ABC Store" / "Sent ₹450"
  const outgoingAbc = parseFinancialDocumentText(
    'Google Pay\nPaid to ABC Store\nSent ₹450\nPayment successful',
    sampleCategories
  );
  assert.equal(outgoingAbc.amount, 450);
  assert.equal(outgoingAbc.transactionType, 'EXPENSE');
  assert.equal(outgoingAbc.paymentStatus, 'SUCCESS');
  assert.equal(outgoingAbc.merchantOrSender, 'ABC Store');

  // Refund must beat generic incoming ("Refund received ₹200")
  const refundCase = parseFinancialDocumentText(
    'Amazon\nRefund received ₹200\nCompleted',
    sampleCategories
  );
  assert.equal(refundCase.amount, 200);
  assert.equal(refundCase.transactionType, 'REFUND');
  assert.equal(refundCase.classification, 'REFUND');

  // Failed & Pending
  const failedCase = parseFinancialDocumentText('Payment failed ₹500', sampleCategories);
  assert.equal(failedCase.amount, 500);
  assert.equal(failedCase.classification, 'FAILED');

  const pendingCase = parseFinancialDocumentText('Payment pending ₹300', sampleCategories);
  assert.equal(pendingCase.amount, 300);
  assert.equal(pendingCase.classification, 'PENDING');

  // Distractor immunity: cashback, balance, phone number, UPI ID, UTR, masked A/c must NEVER win
  const multiValues = parseFinancialDocumentText(
    'Google Pay\nPaid to Mega Mart\nPaid ₹850.00\nCompleted\nYou won Cashback ₹25\nAvailable Balance ₹14,320.50\nPhone: +91 98765 43210\nUPI ID: megamart99@okicici\nA/c XX4821\nUPI Transaction ID: 612345678901\n10 Nov 2026',
    sampleCategories
  );
  assert.equal(multiValues.amount, 850);
  assert.equal(multiValues.currency, 'INR');
  assert.equal(multiValues.transactionType, 'EXPENSE');
});

test('Smart Expense Scanner API: real WinRT OCR, AI failure fallback, validation, duplicates, confirmation to analytics, privacy & cancel cleanup', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-scanner-test-'));
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = path.join(tmpDir, 'receipts');
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomVisionHandler(null);
    setCustomOcrHandler(null);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) {
      delete process.env.RECEIPTS_DIR;
    } else {
      process.env.RECEIPTS_DIR = prevReceiptsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const today = new Date().toISOString().slice(0, 10);

  const userA = createClient(baseUrl);
  const userB = createClient(baseUrl);

  // Unauthenticated scanner request must fail with 401
  assert.equal((await fetch(`${baseUrl}/api/scanner/history`)).status, 401);

  await userA.request('/api/auth/status');
  const regA = await userA.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Scanner User A', email: 'scan.a@example.com', password: 'Password#123' }),
  });
  assert.equal(regA.status, 201);

  await userB.request('/api/auth/status');
  await userB.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Scanner User B', email: 'scan.b@example.com', password: 'Password#123' }),
  });

  // Render real handwritten-style receipt PNG + blank unreadable PNG
  const handwrittenPng = await generateTestPngFixture(path.join(tmpDir, 'handwritten.png'), [
    'Date: 12/12/2026',
    'Milk - Rs 40',
    'Vegetables - Rs 120',
    'Bus - Rs 30',
    'Snacks - Rs 50',
    'Total - Rs 240',
  ]);
  const blankPng = await generateTestPngFixture(path.join(tmpDir, 'blank.png'), ['']);

  // Scenario 19: AI provider failure gracefully triggers real Windows WinRT OCR fallback!
  setCustomVisionHandler(async () => {
    throw new Error('Simulated Gemini timeout');
  });

  // Scenario 2 & 14: Analyze multi-expense handwritten list via multipart/form-data and REAL WinRT OCR
  const multiForm = new FormData();
  multiForm.append('receipt', new Blob([handwrittenPng], { type: 'image/png' }), 'handwritten_list.png');
  multiForm.append('hint', 'handwritten');
  const scanMulti = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    body: multiForm,
  });
  assert.equal(scanMulti.status, 201);
  const ext = scanMulti.body.data.extraction;
  const docId = scanMulti.body.data.document.id;
  assert.equal(ext.provider.fallbackUsed, true);
  assert.equal(ext.date, '2026-12-12');
  assert.ok(ext.itemizedCandidates.length >= 4, `Expected >=4 items, got ${ext.itemizedCandidates.length}`);
  assert.equal(ext.defaultSaveMode, 'itemized');

  // Verify GET /api/scanner/history and GET /api/scanner/:id aliases + privacy isolation
  const historyRes = await userA.request('/api/scanner/history');
  assert.equal(historyRes.status, 200);
  assert.ok(Array.isArray(historyRes.body.data));
  assert.ok(historyRes.body.data.some((d) => d.id === docId));

  const detailA = await userA.request(`/api/scanner/${docId}`);
  assert.equal(detailA.status, 200);
  assert.equal(detailA.body.data.id, docId);
  assert.equal(detailA.body.data.originalFilename, 'handwritten_list.png');
  const detailB = await userB.request(`/api/scanner/${docId}`);
  assert.equal(detailB.status, 404);

  // Privacy check: User A can preview their own uploaded document; User B gets 404
  const previewA = await userA.request(`/api/scanner/documents/${docId}/preview`);
  assert.equal(previewA.status, 200);
  const previewB = await userB.request(`/api/scanner/documents/${docId}/preview`);
  assert.equal(previewB.status, 404);

  // Scenario 20 & 21: User edits item date to today & saves verified items -> Dashboard & Analytics update
  const editedItems = ext.itemizedCandidates.slice(0, 4).map((cand, idx) => ({
    type: 'expense',
    amountPaise: cand.amountPaise,
    categoryId: cand.categoryId,
    description: idx === 0 ? 'Fresh Milk (Edited)' : cand.description,
    paymentMethod: 'Cash',
    transactionDate: today,
    referenceNumber: null,
    verificationStatus: idx === 0 ? 'user_edited' : 'user_confirmed',
  }));

  const saveRes = await userA.request('/api/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify({
      documentId: docId,
      sourceType: 'handwritten_scan',
      extractionConfidence: ext.confidence,
      deleteSourceImageAfterSave: false,
      items: editedItems,
    }),
  });
  assert.equal(saveRes.status, 201);
  assert.equal(saveRes.body.data.savedCount, 4);

  const dashAfter = await userA.request('/api/dashboard/summary?preset=this_month');
  assert.equal(dashAfter.status, 200);
  const expectedTotalPaise = editedItems.reduce((acc, i) => acc + i.amountPaise, 0);
  assert.equal(dashAfter.body.data.summary.totalExpensesPaise, expectedTotalPaise);

  // Scenario 10 & 12: Failed payment / Refund / Incoming not auto-selected as expense
  setCustomVisionHandler(async () => ({
    documentType: 'GPAY_SCREENSHOT',
    transactionType: 'EXPENSE',
    paymentStatus: 'FAILED',
    merchant: 'ABC Store',
    description: 'Failed Order',
    amount: 450,
    currency: 'INR',
    date: today,
    time: '18:30',
    category: 'Shopping',
    paymentMethod: 'UPI',
    referenceNumber: 'FAIL999',
    items: [],
    confidence: 0.95,
    uncertainFields: [],
  }));
  const failedScan = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'gpay_failed.png' },
    body: blankPng,
  });
  assert.equal(failedScan.status, 201);
  assert.equal(failedScan.body.data.extraction.shouldSuggestAsExpense, false);
  assert.equal(failedScan.body.data.extraction.combinedCandidate.selectedForSave, false);

  // Scenario 22: Cancel upload via DELETE /api/scanner/:id alias removes document cleanly and leaves analytics unchanged
  const cancelRes = await userA.request(`/api/scanner/${failedScan.body.data.document.id}`, {
    method: 'DELETE',
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(
    (await userA.request(`/api/scanner/documents/${failedScan.body.data.document.id}/preview`)).status,
    404
  );
  assert.equal(
    (await userA.request(`/api/scanner/${failedScan.body.data.document.id}`)).status,
    404
  );

  // Scenario 15: Duplicate transaction detection blocks silent duplicates with 409
  setCustomVisionHandler(async () => ({
    documentType: 'UPI_TRANSACTION',
    transactionType: 'EXPENSE',
    paymentStatus: 'SUCCESS',
    merchant: 'Fresh Milk (Edited)',
    description: 'Fresh Milk (Edited)',
    amount: editedItems[0].amountPaise / 100,
    currency: 'INR',
    date: today,
    time: null,
    category: 'Food',
    paymentMethod: 'Cash',
    referenceNumber: 'DUPREF101',
    items: [],
    confidence: 0.94,
    uncertainFields: [],
  }));
  const dupScan = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'dup.png' },
    body: blankPng,
  });
  assert.equal(dupScan.status, 201);
  assert.equal(dupScan.body.data.extraction.combinedCandidate.duplicateCheck.isDuplicateLikely, true);

  const blockedDupConfirm = await userA.request('/api/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify({
      documentId: dupScan.body.data.document.id,
      sourceType: 'upi_screenshot',
      deleteSourceImageAfterSave: true,
      items: [
        {
          type: 'expense',
          amountPaise: editedItems[0].amountPaise,
          categoryId: editedItems[0].categoryId,
          description: 'Fresh Milk (Edited)',
          paymentMethod: 'Cash',
          transactionDate: today,
          referenceNumber: 'DUPREF101',
        },
      ],
    }),
  });
  assert.equal(blockedDupConfirm.status, 409);
  assert.equal(blockedDupConfirm.body.error.code, 'DUPLICATE_TRANSACTION_DETECTED');

  // Scenario 16: Spoofed invalid file rejected (text pretending to be jpg)
  const spoofedRes = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', 'X-Filename': 'fake.jpg' },
    body: Buffer.from('<html>not a real jpeg image</html>', 'utf8'),
  });
  assert.equal(spoofedRes.status, 400);

  // Scenario 17: Oversized (> 10 MB) rejected cleanly with 413
  const oversizedBuffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(10 * 1024 * 1024 + 5000, 0),
  ]);
  const oversizedRes = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', 'X-Filename': 'huge.jpg' },
    body: oversizedBuffer,
  });
  assert.equal(oversizedRes.status, 413);

  // Scenario 18: Completely blank unreadable image returns low confidence safely with no invented amounts
  setCustomVisionHandler(null);
  const blankRes = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'blank.png' },
    body: blankPng,
  });
  assert.equal(blankRes.status, 201);
  assert.equal(blankRes.body.data.extraction.amount, null);
  assert.ok(blankRes.body.data.extraction.confidence <= 0.3);

  // PDF document upload extraction works cleanly
  const pdfBuffer = buildMinimalTextPdf('Paid to Book Cafe Rs 199 on 2026-12-12');
  const pdfRes = await userA.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-Filename': 'bill.pdf' },
    body: pdfBuffer,
  });
  assert.equal(pdfRes.status, 201);
  assert.equal(pdfRes.body.data.extraction.amount, 199);
});

test('Realistic INR screenshot OCR & accounting integration: ₹1/₹10/₹100/₹1,000/₹1,250.50, incoming vs outgoing, refund, dark-mode, blurry & distractors', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-inr-ocr-test-'));
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = path.join(tmpDir, 'receipts');
  initDatabase(path.join(tmpDir, 'inr.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomVisionHandler(null);
    setCustomOcrHandler(null);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) {
      delete process.env.RECEIPTS_DIR;
    } else {
      process.env.RECEIPTS_DIR = prevReceiptsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = createClient(baseUrl);
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);

  await client.request('/api/auth/status');
  const reg = await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'INR Tester', email: 'inr.test@example.com', password: 'Password#123' }),
  });
  assert.equal(reg.status, 201);

  // Set a monthly budget so we verify Remaining Budget updates strictly on EXPENSES, not INCOME/REFUND/FAILED
  const budgetRes = await client.request('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ month: currentMonth, limitPaise: 100000 }), // ₹1,000.00
  });
  assert.equal(budgetRes.status, 200);

  async function scanImageLines(name, lines, opts = {}) {
    const pngBuf = await generateTestPngFixture(path.join(tmpDir, `${name}.png`), lines, opts);
    const form = new FormData();
    form.append('receipt', new Blob([pngBuf], { type: 'image/png' }), `${name}.png`);
    form.append('hint', opts.hint || 'upi');
    const res = await client.request('/api/scanner/analyze', { method: 'POST', body: form });
    assert.equal(res.status, 201, `Scan failed for ${name}`);
    return res.body.data;
  }

  // Test real Windows WinRT OCR on rendered payment screenshots:
  const oneRupee = await scanImageLines('rupee-1', ['Google Pay', 'Paid to Tea Stall', '₹1', 'Completed']);
  assert.equal(oneRupee.extraction.amount, 1);
  assert.equal(oneRupee.extraction.currency, 'INR');
  assert.equal(oneRupee.extraction.transactionType, 'EXPENSE');

  const tenRupees = await scanImageLines('rupee-10', ['Paid ₹10', 'Completed']);
  assert.equal(tenRupees.extraction.amount, 10);

  const hundredRupees = await scanImageLines('rupee-100', ['Paid ₹ 100', 'Payment successful']);
  assert.equal(hundredRupees.extraction.amount, 100);

  const thousandRupees = await scanImageLines('rupee-1000', ['Total Amount ₹1,000', 'Completed']);
  assert.equal(thousandRupees.extraction.amount, 1000);

  const decimalRupees = await scanImageLines('rupee-1250-50', ['Paid to Grocery Store', 'Paid ₹1,250.50', 'Successful']);
  assert.equal(decimalRupees.extraction.amount, 1250.5);

  const rs500Receipt = await scanImageLines('rs-500', ['Fresh Mart Store', 'Rs. 500', 'Paid'], { hint: 'receipt' });
  assert.equal(rs500Receipt.extraction.amount, 500);

  // Dark-mode incoming payment ("From Rajesh Roy / Received ₹1 / Money received / 10 Nov 2026, 07:41 AM")
  const incomingDark = await scanImageLines(
    'incoming-dark',
    ['Google Pay', 'From Rajesh Roy', 'Received ₹1', 'Money received', 'Completed', '10 Nov 2026, 07:41 AM'],
    { darkMode: true }
  );
  assert.equal(incomingDark.extraction.amount, 1);
  assert.equal(incomingDark.extraction.transactionType, 'INCOME');
  assert.equal(incomingDark.extraction.paymentStatus, 'SUCCESS');
  assert.equal(incomingDark.extraction.shouldSuggestAsExpense, false);
  assert.equal(incomingDark.extraction.shouldSuggestAsIncome, true);
  assert.equal(incomingDark.extraction.combinedCandidate.type, 'income');

  // Outgoing Sent ₹450
  const outgoingSent = await scanImageLines('outgoing-450', [
    'PhonePe',
    'Paid to ABC Store',
    'Sent ₹450',
    'Payment successful',
  ]);
  assert.equal(outgoingSent.extraction.amount, 450);
  assert.equal(outgoingSent.extraction.transactionType, 'EXPENSE');
  assert.equal(outgoingSent.extraction.combinedCandidate.type, 'expense');

  // Failed & Pending
  const failedImg = await scanImageLines('failed-500', ['Payment failed ₹500', 'Try again']);
  assert.equal(failedImg.extraction.amount, 500);
  assert.equal(failedImg.extraction.paymentStatus, 'FAILED');
  assert.equal(failedImg.extraction.combinedCandidate.selectedForSave, false);

  const pendingImg = await scanImageLines('pending-300', ['Payment pending ₹300', 'Awaiting bank']);
  assert.equal(pendingImg.extraction.amount, 300);
  assert.equal(pendingImg.extraction.paymentStatus, 'PENDING');
  assert.equal(pendingImg.extraction.combinedCandidate.selectedForSave, false);

  // Refund screenshot
  const refundImg = await scanImageLines('refund-200', ['Amazon', 'Refund received ₹200', 'Completed']);
  assert.equal(refundImg.extraction.amount, 200);
  assert.equal(refundImg.extraction.transactionType, 'REFUND');
  assert.equal(refundImg.extraction.combinedCandidate.type, 'refund');

  // Blurry screenshot (1.9x downscale blur)
  const blurryImg = await scanImageLines(
    'blurry-250',
    ['Paid ₹250.00', 'Completed'],
    { blurScale: 1.9, fontSize: 24 }
  );
  assert.equal(blurryImg.extraction.amount, 250);

  // Multiple currency values + cashback + balance + phone + UTR distractors
  const distractorImg = await scanImageLines('distractors-850', [
    'Google Pay',
    'Paid to Mega Mart',
    'Paid ₹850.00',
    'Completed',
    'You won Cashback ₹25',
    'Available Balance ₹14,320.50',
    'Phone: +91 98765 43210',
    'UTR 612345678901',
  ]);
  assert.equal(distractorImg.extraction.amount, 850);

  // Confirm INCOME (₹1) -> increases totalIncome ONLY; expenses and remaining budget stay untouched!
  const saveInc = await client.request('/api/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify({
      documentId: incomingDark.document.id,
      sourceType: incomingDark.extraction.sourceType,
      items: [
        {
          type: 'income',
          currency: 'INR',
          amountPaise: 100,
          categoryId: incomingDark.extraction.combinedCandidate.categoryId,
          description: 'Received from Rajesh Roy',
          paymentMethod: 'UPI',
          transactionDate: today,
        },
      ],
    }),
  });
  assert.equal(saveInc.status, 201);

  const dashAfterInc = await client.request('/api/dashboard/summary?preset=this_month');
  assert.equal(dashAfterInc.body.data.summary.totalIncomePaise, 100);
  assert.equal(dashAfterInc.body.data.summary.totalExpensesPaise, 0);
  assert.equal(dashAfterInc.body.data.summary.remainingBudgetPaise, 100000);

  // Confirm EXPENSE (₹450) -> increases totalExpenses and reduces remaining budget to ₹550
  const saveExp = await client.request('/api/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify({
      documentId: outgoingSent.document.id,
      sourceType: outgoingSent.extraction.sourceType,
      items: [
        {
          type: 'expense',
          currency: 'INR',
          amountPaise: 45000,
          categoryId: outgoingSent.extraction.combinedCandidate.categoryId,
          description: 'ABC Store',
          paymentMethod: 'UPI',
          transactionDate: today,
        },
      ],
    }),
  });
  assert.equal(saveExp.status, 201);

  const dashAfterExp = await client.request('/api/dashboard/summary?preset=this_month');
  assert.equal(dashAfterExp.body.data.summary.totalIncomePaise, 100);
  assert.equal(dashAfterExp.body.data.summary.totalExpensesPaise, 45000);
  assert.equal(dashAfterExp.body.data.summary.remainingBudgetPaise, 55000);

  // Confirm REFUND (₹200) -> recorded via refund_scan on income side without inflating expenses
  const saveRefund = await client.request('/api/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify({
      documentId: refundImg.document.id,
      sourceType: 'refund_scan',
      items: [
        {
          type: 'refund',
          currency: 'INR',
          amountPaise: 20000,
          categoryId: refundImg.extraction.combinedCandidate.categoryId,
          description: 'Amazon',
          paymentMethod: 'UPI',
          transactionDate: today,
        },
      ],
    }),
  });
  assert.equal(saveRefund.status, 201);
  assert.equal(saveRefund.body.data.transactions[0].sourceType, 'refund_scan');
  assert.equal(saveRefund.body.data.transactions[0].type, 'income');

  const dashFinal = await client.request('/api/dashboard/summary?preset=this_month');
  assert.equal(dashFinal.body.data.summary.totalIncomePaise, 20100); // ₹1 + ₹200 refund reversal
  assert.equal(dashFinal.body.data.summary.totalExpensesPaise, 45000); // ₹450 unchanged
});

test('Group D regression suite: blurry/clear INR variants, leading-zero corruption, decimals, subtotal vs total, competing totals, low-confidence & unreadable images', async (t) => {
  const sampleCategories = [
    { id: 1, name: 'Groceries', type: 'expense' },
    { id: 2, name: 'Food', type: 'expense' },
    { id: 3, name: 'Shopping', type: 'expense' },
    { id: 4, name: 'Other expenses', type: 'expense' },
  ];

  // 1-7: Blurry vs clear ₹250, ₹50, ₹0.50, ₹0.00, ₹1,250, ₹2,500.50, Rs. 250, INR 250
  assert.equal(parseMoneyNumber('050.00'), null);
  assert.equal(parseMoneyNumber('0250'), null);
  assert.equal(parseMoneyNumber('0.50'), 0.5);
  assert.equal(parseMoneyNumber('0.00'), null);
  assert.equal(parseMoneyNumber('0.00', { allowZero: true }), 0);

  const blurryWithMaskedWin = parseFinancialDocumentText('Paid ₹250.00\nCompleted\nPaid 050.00', sampleCategories);
  assert.equal(blurryWithMaskedWin.amount, 250);
  assert.equal(blurryWithMaskedWin.amountStatus, 'CONFIRMED');

  const clear250 = parseFinancialDocumentText('ABC Store\nPaid ₹250.00\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(clear250.amount, 250);
  assert.equal(clear250.amountStatus, 'CONFIRMED');
  assert.equal(clear250.requiresUserConfirmation, false);

  const valid50 = parseFinancialDocumentText('Tea Stall\nPaid ₹50.00\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(valid50.amount, 50);
  assert.equal(valid50.amountStatus, 'CONFIRMED');

  const validHalfRupee = parseFinancialDocumentText('Micro Fee\nPaid ₹0.50\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(validHalfRupee.amount, 0.5);
  assert.equal(validHalfRupee.amountStatus, 'CONFIRMED');

  const validZero = parseFinancialDocumentText('Coupon Order\nTotal ₹0.00\n12/12/2026', sampleCategories);
  assert.equal(validZero.amount, 0);
  assert.equal(validZero.amountStatus, 'CONFIRMED');

  const amt1250 = parseFinancialDocumentText('Paid ₹1,250\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(amt1250.amount, 1250);

  const amt250050 = parseFinancialDocumentText('Total Amount ₹2,500.50\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(amt250050.amount, 2500.5);

  const rs250 = parseFinancialDocumentText('Fresh Store\nRs. 250\nPaid\n12/12/2026', sampleCategories);
  assert.equal(rs250.amount, 250);
  assert.equal(rs250.currency, 'INR');

  const inr250 = parseFinancialDocumentText('Fresh Store\nINR 250\nCompleted\n12/12/2026', sampleCategories);
  assert.equal(inr250.amount, 250);
  assert.equal(inr250.currency, 'INR');

  // 8-9: Subtotal vs Final Total (both orderings) vs Multiple Competing Primary Totals
  const subtotalThenGrand = parseFinancialDocumentText(
    'Spice Garden Restaurant\nSubtotal: Rs 250\nCGST: Rs 12.50\nGrand Total: Rs 262.50\n12/12/2026',
    sampleCategories
  );
  assert.equal(subtotalThenGrand.amount, 262.5);
  assert.equal(subtotalThenGrand.amountStatus, 'CONFIRMED');

  const grandThenSubtotal = parseFinancialDocumentText(
    'Spice Garden Restaurant\nGrand Total: Rs 300\nSubtotal: Rs 250\n12/12/2026',
    sampleCategories
  );
  assert.equal(grandThenSubtotal.amount, 300);
  assert.equal(grandThenSubtotal.amountStatus, 'CONFIRMED');

  const competingTotals = parseFinancialDocumentText(
    'Order Summary\nTotal: ₹450\nGrand Total: ₹520\n12/12/2026',
    sampleCategories
  );
  assert.equal(competingTotals.amountStatus, 'MULTIPLE_CANDIDATES');
  assert.equal(competingTotals.requiresUserConfirmation, true);
  assert.ok(competingTotals.uncertainFields.includes('amount'));

  // 10-11: Handwritten list & UPI screenshot
  const handwritten = parseFinancialDocumentText(
    'Date: 12/12/2026\nMilk - ₹40\nVegetables - ₹120\nTotal - ₹160',
    sampleCategories
  );
  assert.equal(handwritten.amount, 160);
  assert.equal(handwritten.items.length, 2);

  const upiShot = parseFinancialDocumentText(
    'Google Pay\nPaid to Metro Station\nPaid ₹45\nCompleted\nUPI Transaction ID: GPY44556677',
    sampleCategories
  );
  assert.equal(upiShot.documentType, 'GPAY_SCREENSHOT');
  assert.equal(upiShot.amount, 45);
  assert.equal(upiShot.paymentMethod, 'UPI');

  // 12-14: Ambiguous leading-zero ONLY -> never guesses 250, never auto-saves 50; unreadable -> UNRECOGNIZED
  const corruptedOnly = parseFinancialDocumentText('Paid 050.00\nCompleted', sampleCategories);
  assert.equal(corruptedOnly.amount, null);
  assert.equal(corruptedOnly.amountStatus, 'POTENTIALLY_CORRUPTED');
  assert.equal(corruptedOnly.requiresUserConfirmation, true);
  assert.ok(corruptedOnly.uncertainFields.includes('amount'));
  assert.ok(corruptedOnly.confidence <= 0.5);

  const unreadableText = parseFinancialDocumentText('###', sampleCategories);
  assert.equal(unreadableText.amount, null);
  assert.equal(unreadableText.amountStatus, 'UNRECOGNIZED');
  assert.ok(unreadableText.confidence <= 0.25);

  // Full API check: corrupted leading-zero OCR & invalid PNG bytes
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-d-'));
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = path.join(tmpDir, 'receipts');
  initDatabase(path.join(tmpDir, 'groupd.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomOcrHandler(null);
    setCustomVisionHandler(null);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) {
      delete process.env.RECEIPTS_DIR;
    } else {
      process.env.RECEIPTS_DIR = prevReceiptsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const client = createClient(`http://127.0.0.1:${port}`);
  await client.request('/api/auth/status');
  await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'GroupD User', email: 'groupd@example.com', password: 'Password#123' }),
  });

  const blankPng = await generateTestPngFixture(path.join(tmpDir, 'blank.png'), ['']);
  setCustomVisionHandler(null);
  setCustomOcrHandler(async () => ({
    rawText: 'Paid 050.00\nCompleted',
    ocrEngine: 'simulated-blur-ocr',
  }));
  const corruptedApiRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'blurry-corrupted.png' },
    body: blankPng,
  });
  assert.equal(corruptedApiRes.status, 201);
  const cExt = corruptedApiRes.body.data.extraction;
  assert.equal(cExt.amount, null);
  assert.equal(cExt.amountStatus, 'POTENTIALLY_CORRUPTED');
  assert.equal(cExt.combinedCandidate.selectedForSave, false);

  const invalidImageRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'corrupt.png' },
    body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0xff]),
  });
  assert.equal(invalidImageRes.status, 400);
});

test('Group K storage: custom RECEIPTS_DIR upload, per-user isolation, non-public paths, deletion & invalid storage guards', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-k-'));
  const customReceiptsDir = path.join(tmpDir, 'custom-var-data-receipts');
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = customReceiptsDir;
  initDatabase(path.join(tmpDir, 'groupk.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomVisionHandler(null);
    setCustomOcrHandler(null);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) {
      delete process.env.RECEIPTS_DIR;
    } else {
      process.env.RECEIPTS_DIR = prevReceiptsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  assert.equal(getReceiptsStorageDirectory(), path.resolve(customReceiptsDir));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const owner = createClient(baseUrl);
  const outsider = createClient(baseUrl);

  await owner.request('/api/auth/status');
  const regOwner = await owner.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Owner K', email: 'ownerk@example.com', password: 'Password#123' }),
  });
  assert.equal(regOwner.status, 201);
  const ownerId = regOwner.body.user.id;

  await outsider.request('/api/auth/status');
  await outsider.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Outsider K', email: 'outsiderk@example.com', password: 'Password#123' }),
  });

  const samplePng = await generateTestPngFixture(path.join(tmpDir, 'sample.png'), ['Paid ₹150', 'Completed']);
  setCustomVisionHandler(async () => ({
    documentType: 'UPI_TRANSACTION',
    transactionType: 'EXPENSE',
    paymentStatus: 'SUCCESS',
    merchant: 'Store K',
    amount: 150,
    currency: 'INR',
    currencySymbol: '₹',
    date: '2026-12-12',
    category: 'Shopping',
    paymentMethod: 'UPI',
    items: [],
    confidence: 0.95,
    uncertainFields: [],
  }));

  // 1. Upload saves inside custom RECEIPTS_DIR/<userId>/...
  const uploadRes = await owner.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'receipt_k.png' },
    body: samplePng,
  });
  assert.equal(uploadRes.status, 201);
  const docId = uploadRes.body.data.document.id;

  const userDir = path.join(customReceiptsDir, String(ownerId));
  const savedFiles = fs.readdirSync(userDir);
  assert.equal(savedFiles.length, 1);

  // 2. Owner preview returns intact PNG bytes; outsider gets 404; unauthenticated gets 401; static path is never public
  const previewOk = await owner.request(`/api/scanner/documents/${docId}/preview`);
  assert.equal(previewOk.status, 200);
  assert.equal(Buffer.from(previewOk.body).subarray(0, 4).toString('hex'), '89504e47');

  const outsiderPreview = await outsider.request(`/api/scanner/documents/${docId}/preview`);
  assert.equal(outsiderPreview.status, 404);

  const unauthPreview = await fetch(`${baseUrl}/api/scanner/documents/${docId}/preview`);
  assert.equal(unauthPreview.status, 401);

  const staticExposure = await fetch(`${baseUrl}/storage/receipts/${ownerId}/${savedFiles[0]}`);
  assert.equal(staticExposure.status, 404);

  // 3. Unsupported mime/magic file rejected
  const unsupportedRes = await owner.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Filename': 'notes.txt' },
    body: Buffer.from('plain text file is not allowed', 'utf8'),
  });
  assert.equal(unsupportedRes.status, 400);

  // 4. Delete physically removes stored file from custom RECEIPTS_DIR
  const delRes = await owner.request(`/api/scanner/${docId}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  assert.equal(fs.readdirSync(userDir).length, 0);

  // 5. Unwritable RECEIPTS_DIR collision throws clean RECEIPT_STORAGE_UNAVAILABLE
  const collisionFile = path.join(tmpDir, 'file-blocker');
  fs.writeFileSync(collisionFile, 'blocked');
  process.env.RECEIPTS_DIR = collisionFile;
  assert.throws(
    () => getReceiptsStorageDirectory(),
    (err) => err.code === 'RECEIPT_STORAGE_UNAVAILABLE'
  );
});

test('Phase 4 AI fallback matrix: primary AI success, missing credentials, error fallback, timeout fallback, Tesseract.js portable OCR & manual review gating', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-phase4-ai-'));
  const prevReceiptsDir = process.env.RECEIPTS_DIR;
  process.env.RECEIPTS_DIR = path.join(tmpDir, 'receipts');
  initDatabase(path.join(tmpDir, 'phase4.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomVisionHandler(null);
    setCustomOcrHandler(null);
    setPortableOcrOnlyModeForTest(false);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevReceiptsDir === undefined) delete process.env.RECEIPTS_DIR;
    else process.env.RECEIPTS_DIR = prevReceiptsDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = createClient(baseUrl);
  await client.request('/api/auth/status');
  await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Phase4 User', email: 'phase4@example.com', password: 'Password#123' }),
  });

  const receiptPng = await generateTestPngFixture(path.join(tmpDir, 'tess-450.png'), [
    'Fresh Store',
    'Paid ₹450.00',
    'Completed',
    '12/12/2026',
  ]);
  const ambiguousPng = await generateTestPngFixture(path.join(tmpDir, 'ambiguous.png'), [
    'Total ₹450.00',
    'Grand Total ₹520.00',
    '12/12/2026',
  ]);
  const blankPng = await generateTestPngFixture(path.join(tmpDir, 'blank4.png'), ['']);

  // 1. Primary AI configured & available
  setCustomVisionHandler(async () => ({
    documentType: 'UPI_TRANSACTION',
    transactionType: 'EXPENSE',
    paymentStatus: 'SUCCESS',
    merchant: 'Primary AI Coffee',
    amount: 320,
    currency: 'INR',
    currencySymbol: '₹',
    date: '2026-12-12',
    category: 'Food',
    paymentMethod: 'UPI',
    items: [],
    confidence: 0.97,
    uncertainFields: [],
  }));
  const primaryRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'primary.png' },
    body: receiptPng,
  });
  assert.equal(primaryRes.status, 201);
  assert.equal(primaryRes.body.data.extraction.provider.providerMode, 'custom-vision');
  assert.equal(primaryRes.body.data.extraction.provider.fallbackUsed, false);
  assert.equal(primaryRes.body.data.extraction.amount, 320);

  // 2. Primary AI credentials unavailable -> real portable Tesseract.js OCR fallback (Linux mode)
  setCustomVisionHandler(null);
  setCustomOcrHandler(null);
  setPortableOcrOnlyModeForTest(true);
  const noCredsRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'nocreds.png' },
    body: receiptPng,
  });
  assert.equal(noCredsRes.status, 201);
  assert.equal(noCredsRes.body.data.extraction.provider.providerMode, 'local-ocr-fallback');
  assert.equal(noCredsRes.body.data.extraction.provider.model, 'tesseract-js-portable');
  assert.equal(noCredsRes.body.data.extraction.amount, 450);

  // 3. Primary AI returns error -> falls back cleanly to Tesseract.js
  setCustomVisionHandler(async () => {
    throw new Error('503 Upstream Vision Error');
  });
  const errFallbackRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'errfallback.png' },
    body: receiptPng,
  });
  assert.equal(errFallbackRes.status, 201);
  assert.equal(errFallbackRes.body.data.extraction.provider.providerMode, 'local-ocr-fallback');
  assert.equal(errFallbackRes.body.data.extraction.provider.fallbackUsed, true);
  assert.ok(errFallbackRes.body.data.extraction.provider.fallbackReason.includes('503'));
  assert.equal(errFallbackRes.body.data.extraction.provider.model, 'tesseract-js-portable');
  assert.equal(errFallbackRes.body.data.extraction.amount, 450);

  // 4. Primary AI request times out -> falls back cleanly to Tesseract.js
  setCustomVisionHandler(async () => {
    throw new Error('Vision request timed out after 12000ms');
  });
  const timeoutFallbackRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'timeoutfallback.png' },
    body: receiptPng,
  });
  assert.equal(timeoutFallbackRes.status, 201);
  assert.equal(timeoutFallbackRes.body.data.extraction.provider.providerMode, 'local-ocr-fallback');
  assert.equal(timeoutFallbackRes.body.data.extraction.provider.fallbackUsed, true);
  assert.ok(timeoutFallbackRes.body.data.extraction.provider.fallbackReason.includes('timed out'));
  assert.equal(timeoutFallbackRes.body.data.extraction.amount, 450);

  // 5-6. Blank/unreadable OCR & ambiguous competing amounts require manual review and NEVER auto-select for save
  setCustomVisionHandler(null);
  const blankFallbackRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'blank4.png' },
    body: blankPng,
  });
  assert.equal(blankFallbackRes.status, 201);
  assert.equal(blankFallbackRes.body.data.extraction.amount, null);
  assert.equal(blankFallbackRes.body.data.extraction.requiresUserConfirmation, true);
  assert.equal(blankFallbackRes.body.data.extraction.combinedCandidate.selectedForSave, false);

  const ambiguousApiRes = await client.request('/api/scanner/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'ambig4.png' },
    body: ambiguousPng,
  });
  assert.equal(ambiguousApiRes.status, 201);
  assert.equal(ambiguousApiRes.body.data.extraction.amountStatus, 'MULTIPLE_CANDIDATES');
  assert.equal(ambiguousApiRes.body.data.extraction.requiresUserConfirmation, true);
  assert.equal(ambiguousApiRes.body.data.extraction.combinedCandidate.selectedForSave, false);
});
