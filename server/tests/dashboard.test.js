import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import bcrypt from 'bcrypt';
import ExcelJS from 'exceljs';
import app from '../src/app.js';
import { closeDatabase, getDatabase, initDatabase } from '../src/config/database.js';
import { seedDefaultCategoriesForUser } from '../database/seeds/defaultCategories.js';
import { getBackupsDirectory } from '../src/services/backupService.js';
import { calculateRemainingBudgetMetrics } from '../src/utils/calculations.js';
import { formatLocalDate } from '../src/utils/dateUtils.js';

function createClient(baseUrl) {
  let cookieHeader = '';
  let csrfToken = '';

  return async function req(endpoint, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...options.headers };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, { ...options, headers });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    }
    const body = await res.json().catch(() => null);
    if (body?.csrfToken) csrfToken = body.csrfToken;
    return { status: res.status, body };
  };
}

test('Dashboard: real SQLite calculations, budget tracking, chart series, and date filtering', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-dash-test-'));
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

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
  const req = createClient(baseUrl);

  // Health check
  const healthRes = await req('/api/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.database, 'connected');

  // Setup user
  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Dashboard User', email: 'dash@local.in', password: 'Password123!' }),
  });

  // Zero-income safe handling
  const zeroSummaryRes = await req('/api/dashboard/summary?preset=this_month');
  assert.equal(zeroSummaryRes.status, 200);
  assert.equal(zeroSummaryRes.body.data.summary.totalIncomePaise, 0);
  assert.equal(zeroSummaryRes.body.data.summary.savingsRate, 0);
  assert.equal(zeroSummaryRes.body.data.summary.expenseRate, 0);

  const catsRes = await req('/api/categories');
  const salaryCat = catsRes.body.data.find((c) => c.type === 'income' && c.name === 'Salary');
  const rentCat = catsRes.body.data.find((c) => c.type === 'expense' && c.name === 'Rent');
  const foodCat = catsRes.body.data.find((c) => c.type === 'expense' && c.name === 'Food');

  const today = formatLocalDate(new Date());

  // Set monthly budget ₹30,000 (3000000 paise)
  const budgetRes = await req('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ limitPaise: 3000000 }),
  });
  assert.equal(budgetRes.status, 200);

  // Add ₹10,000 income (1000000 paise) and ₹15,000 expenses (1500000 paise) -> negative savings check!
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 1000000,
      categoryId: salaryCat.id,
      description: 'Freelance Retainer',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 1000000,
      categoryId: rentCat.id,
      description: 'Monthly Rent',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 500000,
      categoryId: foodCat.id,
      description: 'Groceries',
      paymentMethod: 'Cash',
      transactionDate: today,
    }),
  });

  const summaryRes = await req('/api/dashboard/summary?preset=this_month');
  assert.equal(summaryRes.status, 200);
  const { summary, charts, topExpenseCategories, recentTransactions } = summaryRes.body.data;

  assert.equal(summary.totalIncomePaise, 1000000);
  assert.equal(summary.totalExpensesPaise, 1500000);
  assert.equal(summary.netSavingsPaise, -500000);
  assert.equal(summary.savingsRate, -50);
  assert.equal(summary.expenseRate, 150);
  assert.equal(summary.monthlyBudgetLimitPaise, 3000000);
  assert.equal(summary.remainingBudgetPaise, 1500000);

  assert.equal(charts.monthlySeries.length, 6);
  assert.equal(charts.expenseByCategory.length, 2);
  assert.equal(topExpenseCategories[0].categoryName, 'Rent');
  assert.equal(recentTransactions.length, 3);
});

test('Reports (ExcelJS & PDFKit) and Backup/Restore work securely with integrity validation', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-report-backup-test-'));
  const prevBackupsDir = process.env.BACKUPS_DIR;
  process.env.BACKUPS_DIR = path.join(tmpDir, 'backups');
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (prevBackupsDir === undefined) {
      delete process.env.BACKUPS_DIR;
    } else {
      process.env.BACKUPS_DIR = prevBackupsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let cookieHeader = '';
  let csrfToken = '';

  const req = async (endpoint, options = {}) => {
    const isBinary = options.body instanceof ArrayBuffer || Buffer.isBuffer(options.body);
    const headers = {
      ...(isBinary ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, { ...options, headers });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      if (body?.csrfToken) csrfToken = body.csrfToken;
      return { status: res.status, headers: res.headers, body };
    }
    const arrayBuffer = await res.arrayBuffer();
    return { status: res.status, headers: res.headers, buffer: Buffer.from(arrayBuffer) };
  };

  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Report User', email: 'rep@local.in', password: 'Password123!' }),
  });

  const cats = (await req('/api/categories')).body.data;
  const salaryCat = cats.find((c) => c.name === 'Salary');
  const foodCat = cats.find((c) => c.name === 'Food');
  const today = formatLocalDate(new Date());

  const txCreateRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 2500000,
      categoryId: salaryCat.id,
      description: 'Consulting Fee',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  const incomeTxId = txCreateRes.body.data.id;

  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 325000,
      categoryId: foodCat.id,
      description: 'Team Dinner',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });

  // 1. Excel report verification
  const excelRes = await req('/api/reports/excel?preset=this_month');
  assert.equal(excelRes.status, 200);
  assert.match(
    excelRes.headers.get('content-type'),
    /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(excelRes.buffer);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  assert.deepEqual(sheetNames, [
    'Savings Summary',
    'Income Records',
    'Expense Records',
    'Monthly Summaries',
    'Category Expenses',
    'Budget Summary',
    'Savings Goals',
  ]);

  // 2. PDF report verification (current month & annual)
  const pdfRes = await req('/api/reports/pdf?preset=this_month');
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.equal(pdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

  const annualPdfRes = await req(`/api/reports/pdf?preset=annual&year=${today.slice(0, 4)}`);
  assert.equal(annualPdfRes.status, 200);
  assert.equal(annualPdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

  // 3. Backup creation, listing, download & validation in custom BACKUPS_DIR
  const backupRes = await req('/api/backup', { method: 'POST' });
  assert.equal(backupRes.status, 201);
  const backupFilename = backupRes.body.data.filename;
  assert.ok(backupFilename.endsWith('.db'));

  const listRes = await req('/api/backup');
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.some((b) => b.filename === backupFilename));

  const dlRes = await req(`/api/backup/download/${backupFilename}`);
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.buffer.subarray(0, 15).toString('ascii'), 'SQLite format 3');

  // 4. Reject invalid uploaded backup file
  const invalidRestore = await req('/api/backup/restore-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: Buffer.from('NOT_A_VALID_SQLITE_FILE_CONTENTS_AT_ALL_0123456789'.repeat(4)),
  });
  assert.equal(invalidRestore.status, 400);

  // 5. Delete transaction, then restore backup and confirm transaction returns + recovery snapshot created
  await req(`/api/transactions/${incomeTxId}`, { method: 'DELETE' });
  const afterDelete = await req('/api/transactions?preset=this_month');
  assert.equal(afterDelete.body.data.items.length, 1);

  const restoreRes = await req('/api/backup/restore', {
    method: 'POST',
    body: JSON.stringify({ filename: backupFilename }),
  });
  assert.equal(restoreRes.status, 200);
  assert.ok(restoreRes.body.data.recoveryBackup.startsWith('pre-restore-recovery-'));

  const afterRestore = await req('/api/transactions?preset=this_month');
  assert.equal(afterRestore.body.data.items.length, 2);
});

test('Remaining Budget: edge cases, dynamic CRUD updates, month switching, and multi-user isolation', async (t) => {
  // Unit assertions on pure integer-paise formula
  assert.deepEqual(calculateRemainingBudgetMetrics(0, 50000), {
    totalBudget: 0,
    totalExpenses: 50000,
    remainingBudget: 0,
    budgetUsagePercentage: 0,
    isBudgetExceeded: false,
    exceededAmount: 0,
    hasBudgetConfigured: false,
  });
  assert.deepEqual(calculateRemainingBudgetMetrics(1000000, 650000), {
    totalBudget: 1000000,
    totalExpenses: 650000,
    remainingBudget: 350000,
    budgetUsagePercentage: 65,
    isBudgetExceeded: false,
    exceededAmount: 0,
    hasBudgetConfigured: true,
  });
  assert.deepEqual(calculateRemainingBudgetMetrics(1000000, 1000000), {
    totalBudget: 1000000,
    totalExpenses: 1000000,
    remainingBudget: 0,
    budgetUsagePercentage: 100,
    isBudgetExceeded: false,
    exceededAmount: 0,
    hasBudgetConfigured: true,
  });
  assert.deepEqual(calculateRemainingBudgetMetrics(1000000, 1250000), {
    totalBudget: 1000000,
    totalExpenses: 1250000,
    remainingBudget: 0,
    budgetUsagePercentage: 125,
    isBudgetExceeded: true,
    exceededAmount: 250000,
    hasBudgetConfigured: true,
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-remaining-budget-test-'));
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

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

  const makeClient = () => {
    let cookieHeader = '';
    let csrfToken = '';
    return async (endpoint, options = {}) => {
      const headers = { 'Content-Type': 'application/json', ...options.headers };
      if (cookieHeader) headers.Cookie = cookieHeader;
      if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) {
        headers['X-CSRF-Token'] = csrfToken;
      }
      const res = await fetch(`${baseUrl}${endpoint}`, { ...options, headers });
      const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      if (setCookies.length > 0) {
        cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
      }
      const body = await res.json().catch(() => null);
      if (body?.csrfToken) csrfToken = body.csrfToken;
      return { status: res.status, body };
    };
  };

  const req = makeClient();
  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Budget User', email: 'budget@local.in', password: 'Password123!' }),
  });

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentDate = formatLocalDate(now);
  const prevDateObj = new Date(now.getFullYear(), now.getMonth() - 1, 12);
  const prevMonth = `${prevDateObj.getFullYear()}-${String(prevDateObj.getMonth() + 1).padStart(2, '0')}`;
  const prevDate = formatLocalDate(prevDateObj);
  const emptyMonthObj = new Date(now.getFullYear(), now.getMonth() - 2, 10);
  const emptyMonth = `${emptyMonthObj.getFullYear()}-${String(emptyMonthObj.getMonth() + 1).padStart(2, '0')}`;

  const cats = (await req('/api/categories')).body.data;
  const foodCat = cats.find((c) => c.type === 'expense' && c.name === 'Food');

  // 1. No budget configured
  const noBudgetRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(noBudgetRes.status, 200);
  assert.deepEqual(noBudgetRes.body.data.remainingBudget, {
    month: currentMonth,
    totalBudget: 0,
    totalExpenses: 0,
    remainingBudget: 0,
    budgetUsagePercentage: 0,
    isBudgetExceeded: false,
    exceededAmount: 0,
    hasBudgetConfigured: false,
  });

  // 2. Budget configured (₹10,000) with no expenses
  await req('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ month: currentMonth, limitPaise: 1000000 }),
  });
  const zeroExpRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(zeroExpRes.body.data.remainingBudget.totalBudget, 1000000);
  assert.equal(zeroExpRes.body.data.remainingBudget.totalExpenses, 0);
  assert.equal(zeroExpRes.body.data.remainingBudget.remainingBudget, 1000000);
  assert.equal(zeroExpRes.body.data.remainingBudget.budgetUsagePercentage, 0);

  // 3. Partial budget usage: add ₹6,500 expense -> ₹3,500 remaining, 65%
  const exp1 = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 650000,
      categoryId: foodCat.id,
      description: 'Groceries',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    }),
  });
  const exp1Id = exp1.body.data.id;

  const partialRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(partialRes.body.data.remainingBudget.totalExpenses, 650000);
  assert.equal(partialRes.body.data.remainingBudget.remainingBudget, 350000);
  assert.equal(partialRes.body.data.remainingBudget.budgetUsagePercentage, 65);
  assert.equal(partialRes.body.data.remainingBudget.isBudgetExceeded, false);
  assert.equal(partialRes.body.data.remainingBudget.exceededAmount, 0);

  // 4. Edit expense to ₹10,000 -> exactly 100% usage
  await req(`/api/transactions/${exp1Id}`, {
    method: 'PUT',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 1000000,
      categoryId: foodCat.id,
      description: 'Groceries updated',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    }),
  });
  const exactRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(exactRes.body.data.remainingBudget.remainingBudget, 0);
  assert.equal(exactRes.body.data.remainingBudget.budgetUsagePercentage, 100);
  assert.equal(exactRes.body.data.remainingBudget.isBudgetExceeded, false);

  // 5. Add second expense ₹2,500 -> exceeded by ₹2,500 (125%)
  const exp2 = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 250000,
      categoryId: foodCat.id,
      description: 'Dining out',
      paymentMethod: 'Cash',
      transactionDate: currentDate,
    }),
  });
  const exp2Id = exp2.body.data.id;

  const exceededRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(exceededRes.body.data.remainingBudget.totalExpenses, 1250000);
  assert.equal(exceededRes.body.data.remainingBudget.remainingBudget, 0);
  assert.equal(exceededRes.body.data.remainingBudget.budgetUsagePercentage, 125);
  assert.equal(exceededRes.body.data.remainingBudget.isBudgetExceeded, true);
  assert.equal(exceededRes.body.data.remainingBudget.exceededAmount, 250000);

  // 6. Delete first expense -> drops back to ₹2,500 spent (25%, ₹7,500 remaining)
  await req(`/api/transactions/${exp1Id}`, { method: 'DELETE' });
  const afterDeleteRes = await req(`/api/dashboard/summary?month=${currentMonth}`);
  assert.equal(afterDeleteRes.body.data.remainingBudget.totalExpenses, 250000);
  assert.equal(afterDeleteRes.body.data.remainingBudget.remainingBudget, 750000);
  assert.equal(afterDeleteRes.body.data.remainingBudget.budgetUsagePercentage, 25);
  assert.equal(afterDeleteRes.body.data.remainingBudget.isBudgetExceeded, false);
  await req(`/api/transactions/${exp2Id}`, { method: 'DELETE' });

  // 7. Switching between months (different budget in prevMonth, no budget in emptyMonth)
  await req('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ month: prevMonth, limitPaise: 500000 }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 200000,
      categoryId: foodCat.id,
      description: 'Prev month food',
      paymentMethod: 'UPI',
      transactionDate: prevDate,
    }),
  });

  const prevMonthSummary = await req(`/api/dashboard/summary?month=${prevMonth}`);
  assert.equal(prevMonthSummary.body.data.remainingBudget.month, prevMonth);
  assert.equal(prevMonthSummary.body.data.remainingBudget.totalBudget, 500000);
  assert.equal(prevMonthSummary.body.data.remainingBudget.totalExpenses, 200000);
  assert.equal(prevMonthSummary.body.data.remainingBudget.remainingBudget, 300000);
  assert.equal(prevMonthSummary.body.data.remainingBudget.budgetUsagePercentage, 40);

  const emptyMonthSummary = await req(`/api/dashboard/summary?month=${emptyMonth}`);
  assert.equal(emptyMonthSummary.body.data.remainingBudget.month, emptyMonth);
  assert.equal(emptyMonthSummary.body.data.remainingBudget.hasBudgetConfigured, false);
  assert.equal(emptyMonthSummary.body.data.remainingBudget.totalBudget, 0);

  // 8. Multiple users with separate budgets & zero cross-user leakage
  const client1 = makeClient();
  const client2 = makeClient();
  await client1('/api/auth/status');
  const reg1Res = await client1('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'User One', email: 'user1@local.in', password: 'Password123!' }),
  });
  assert.equal(reg1Res.status, 201);

  await client2('/api/auth/status');
  const reg2Res = await client2('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'User Two', email: 'user2@local.in', password: 'Password123!' }),
  });
  assert.equal(reg2Res.status, 201);

  // User 1: ₹10,000 budget, ₹6,500 expense in currentMonth
  await client1('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ month: currentMonth, limitPaise: 1000000 }),
  });
  const u1Food = (await client1('/api/categories?type=expense')).body.data.find((c) => c.name === 'Food');
  await client1('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 650000,
      categoryId: u1Food.id,
      description: 'User 1 expense',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    }),
  });

  // User 2: ₹20,000 budget, ₹25,000 expense in currentMonth
  await client2('/api/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify({ month: currentMonth, limitPaise: 2000000 }),
  });
  const u2Food = (await client2('/api/categories?type=expense')).body.data.find((c) => c.name === 'Food');
  await client2('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 2500000,
      categoryId: u2Food.id,
      description: 'User 2 expense',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    }),
  });

  const u1Summary = await client1(`/api/dashboard/summary?month=${currentMonth}`);
  const u2Summary = await client2(`/api/dashboard/summary?month=${currentMonth}`);

  assert.equal(u1Summary.body.data.remainingBudget.totalBudget, 1000000);
  assert.equal(u1Summary.body.data.remainingBudget.totalExpenses, 650000);
  assert.equal(u1Summary.body.data.remainingBudget.remainingBudget, 350000);
  assert.equal(u1Summary.body.data.remainingBudget.budgetUsagePercentage, 65);
  assert.equal(u1Summary.body.data.remainingBudget.isBudgetExceeded, false);

  assert.equal(u2Summary.body.data.remainingBudget.totalBudget, 2000000);
  assert.equal(u2Summary.body.data.remainingBudget.totalExpenses, 2500000);
  assert.equal(u2Summary.body.data.remainingBudget.remainingBudget, 0);
  assert.equal(u2Summary.body.data.remainingBudget.budgetUsagePercentage, 125);
  assert.equal(u2Summary.body.data.remainingBudget.isBudgetExceeded, true);
  assert.equal(u2Summary.body.data.remainingBudget.exceededAmount, 500000);
});

test('Group J storage: custom DB_PATH & BACKUPS_DIR error handling on unwritable paths', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-j-'));
  const collisionFile = path.join(tmpDir, 'not-a-directory');
  fs.writeFileSync(collisionFile, 'file-blocker');
  const prevBackupsDir = process.env.BACKUPS_DIR;

  t.after(() => {
    if (prevBackupsDir === undefined) {
      delete process.env.BACKUPS_DIR;
    } else {
      process.env.BACKUPS_DIR = prevBackupsDir;
    }
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Invalid DB parent path (regular file blocking directory creation) throws safely
  assert.throws(() =>
    initDatabase(path.join(collisionFile, 'blocked.db'), {
      superadminPassword: 'TestOnly#SuperAdmin!2026',
    })
  );

  // Invalid BACKUPS_DIR throws BACKUP_STORAGE_UNAVAILABLE without crashing process
  process.env.BACKUPS_DIR = collisionFile;
  assert.throws(
    () => getBackupsDirectory(),
    (err) => err.code === 'BACKUP_STORAGE_UNAVAILABLE'
  );
});

test('Large Excel & PDF reports: accurate INR formatting, dates, categories, totals, and ExcelJS WorkbookWriter', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-large-reports-'));
  initDatabase(path.join(tmpDir, 'reports-large.db'), {
    superadminPassword: 'TestOnly#SuperAdmin!2026',
  });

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
  let cookieHeader = '';
  let csrfToken = '';

  const req = async (endpoint, options = {}) => {
    const headers = { 'Content-Type': 'application/json', ...options.headers };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, { ...options, headers });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      if (body?.csrfToken) csrfToken = body.csrfToken;
      return { status: res.status, headers: res.headers, body };
    }
    return {
      status: res.status,
      headers: res.headers,
      buffer: Buffer.from(await res.arrayBuffer()),
    };
  };

  await req('/api/auth/status');
  const setupRes = await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Large Report User',
      email: 'largereports@local.in',
      password: 'Password123!',
    }),
  });
  const userId = setupRes.body.user.id;
  const db = getDatabase();
  const cats = db
    .prepare('SELECT id, name, type FROM categories WHERE user_id = ?')
    .all(userId);
  const salaryCat = cats.find((c) => c.name === 'Salary' && c.type === 'income');
  const foodCat = cats.find((c) => c.name === 'Food' && c.type === 'expense');
  const shoppingCat = cats.find((c) => c.name === 'Shopping' && c.type === 'expense');

  // Seed 240 transactions (40 income + 200 expense across two months) in SQLite inside a transaction
  const insertStmt = db.prepare(`
    INSERT INTO transactions (user_id, category_id, type, amount_paise, description, payment_method, transaction_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  let expectedIncomePaise = 0;
  let expectedExpensePaise = 0;
  let expectedNovIncomePaise = 0;
  let expectedNovExpensePaise = 0;

  const seedTx = db.transaction(() => {
    for (let i = 0; i < 40; i++) {
      const inNov = i < 15;
      const dateStr = inNov ? '2026-11-15' : '2026-12-10';
      const amtPaise = 500000 + i * 250; // ₹5,000.00+
      expectedIncomePaise += amtPaise;
      if (inNov) expectedNovIncomePaise += amtPaise;
      insertStmt.run(userId, salaryCat.id, 'income', amtPaise, `Payroll #${i + 1}`, 'Bank transfer', dateStr);
    }
    for (let i = 0; i < 200; i++) {
      const inNov = i < 80;
      const dateStr = inNov ? '2026-11-18' : '2026-12-11';
      const cat = i % 2 === 0 ? foodCat : shoppingCat;
      const amtPaise = 12550 + i * 100; // ₹125.50+
      expectedExpensePaise += amtPaise;
      if (inNov) expectedNovExpensePaise += amtPaise;
      insertStmt.run(userId, cat.id, 'expense', amtPaise, `Purchase #${i + 1}`, 'UPI', dateStr);
    }
    db.prepare(
      `INSERT INTO monthly_budgets (user_id, category_id, month, limit_paise) VALUES (?, ?, '2026-12', 2000000)`
    ).run(userId, foodCat.id);
    db.prepare(
      `INSERT INTO savings_goals (user_id, name, target_amount_paise, current_amount_paise, status)
       VALUES (?, 'Emergency Reserve', 10000000, 2500000, 'active')`
    ).run(userId);
  });
  seedTx();

  // 1. All-time large Excel download & full workbook parse verification
  const excelAllRes = await req('/api/reports/excel?preset=all');
  assert.equal(excelAllRes.status, 200);
  assert.match(excelAllRes.headers.get('content-disposition') || '', /personal-finance-all-time\.xlsx/);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(excelAllRes.buffer);
  assert.equal(wb.worksheets.length, 7);

  const summarySheet = wb.getWorksheet('Savings Summary');
  assert.equal(summarySheet.getRow(5).getCell(2).value, Number((expectedIncomePaise / 100).toFixed(2)));
  assert.equal(summarySheet.getRow(5).getCell(2).numFmt, '"₹"#,##0.00');
  assert.equal(summarySheet.getRow(6).getCell(2).value, Number((expectedExpensePaise / 100).toFixed(2)));
  assert.equal(
    summarySheet.getRow(7).getCell(2).value,
    Number(((expectedIncomePaise - expectedExpensePaise) / 100).toFixed(2))
  );

  const expenseSheet = wb.getWorksheet('Expense Records');
  assert.equal(expenseSheet.rowCount, 202); // 1 header + 200 expenses + 1 TOTAL row
  const expenseTotalRow = expenseSheet.getRow(202);
  assert.equal(expenseTotalRow.getCell(1).value, 'TOTAL');
  assert.equal(expenseTotalRow.getCell(2).value, '200 record(s)');
  assert.equal(expenseTotalRow.getCell(5).value, Number((expectedExpensePaise / 100).toFixed(2)));
  assert.equal(expenseTotalRow.getCell(5).numFmt, '"₹"#,##0.00');

  const categorySheet = wb.getWorksheet('Category Expenses');
  assert.ok(categorySheet.rowCount >= 4);
  const goalSheet = wb.getWorksheet('Savings Goals');
  assert.equal(goalSheet.getRow(2).getCell(1).value, 'Emergency Reserve');

  // 2. Date-filtered custom Excel report (November only)
  const excelNovRes = await req('/api/reports/excel?preset=custom&startDate=2026-11-01&endDate=2026-11-30');
  assert.equal(excelNovRes.status, 200);
  assert.match(excelNovRes.headers.get('content-disposition') || '', /personal-finance-custom-2026-11-01\.xlsx/);
  const novWb = new ExcelJS.Workbook();
  await novWb.xlsx.load(excelNovRes.buffer);
  const novExpenses = novWb.getWorksheet('Expense Records');
  assert.equal(novExpenses.rowCount, 82); // 1 header + 80 Nov rows + TOTAL
  assert.equal(novExpenses.getRow(82).getCell(5).value, Number((expectedNovExpensePaise / 100).toFixed(2)));
  assert.equal(
    novWb.getWorksheet('Savings Summary').getRow(5).getCell(2).value,
    Number((expectedNovIncomePaise / 100).toFixed(2))
  );

  // 3. Verify ExcelJS WorkbookWriter streaming remains intact with patched glob/unzipper/uuid overrides
  const streamChunks = [];
  const streamOut = new PassThrough();
  streamOut.on('data', (chunk) => streamChunks.push(chunk));
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: streamOut });
  const ws = writer.addWorksheet('StreamCheck');
  ws.addRow(['Amount', 1250.5]).commit();
  await writer.commit();
  const streamBuf = Buffer.concat(streamChunks);
  assert.equal(streamBuf.subarray(0, 2).toString('utf8'), 'PK');

  // 4. Multi-page PDF report generation verification
  const pdfAllRes = await req('/api/reports/pdf?preset=all&includeAi=false');
  assert.equal(pdfAllRes.status, 200);
  assert.equal(pdfAllRes.headers.get('content-type'), 'application/pdf');
  assert.match(pdfAllRes.headers.get('content-disposition') || '', /personal-finance-all-time\.pdf/);
  assert.equal(pdfAllRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
  assert.ok(pdfAllRes.buffer.includes(Buffer.from('%%EOF')));
  assert.ok(pdfAllRes.buffer.length > 3000, 'Large multi-section PDF should exceed 3 KB');
});
