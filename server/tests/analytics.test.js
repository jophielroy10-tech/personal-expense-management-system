import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import {
  calculateExpenseRate,
  calculateNetSavings,
  calculateSavingsRate,
} from '../src/utils/calculations.js';
import { formatINR, rupeesToPaise } from '../src/utils/currencyUtils.js';
import { formatLocalDate, isValidISODate, resolveDateRange } from '../src/utils/dateUtils.js';

test('Financial calculations and INR paise utilities handle normal, zero, negative, and large amounts', () => {
  assert.equal(rupeesToPaise('100'), 10000);
  assert.equal(rupeesToPaise('19.99'), 1999);
  assert.equal(rupeesToPaise('100000000'), 10000000000);
  assert.match(formatINR(10000), /100\.00/);

  assert.equal(calculateNetSavings(1000000, 400000), 600000);
  assert.equal(calculateSavingsRate(1000000, 400000), 60);
  assert.equal(calculateExpenseRate(1000000, 400000), 40);

  // Zero income safety
  assert.equal(calculateSavingsRate(0, 50000), 0);
  assert.equal(calculateExpenseRate(0, 50000), 0);

  // Negative savings safety
  assert.equal(calculateNetSavings(100000, 150000), -50000);
  assert.equal(calculateSavingsRate(100000, 150000), -50);
  assert.equal(calculateExpenseRate(100000, 150000), 150);
});

test('ISO date validation and date preset resolution work accurately', () => {
  assert.equal(isValidISODate('2026-12-11'), true);
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(isValidISODate('11-12-2026'), false);

  const ref = new Date(2026, 11, 11);
  assert.deepEqual(resolveDateRange('today', null, null, ref), {
    preset: 'today',
    startDate: '2026-12-11',
    endDate: '2026-12-11',
  });
  assert.deepEqual(resolveDateRange('this_week', null, null, ref), {
    preset: 'this_week',
    startDate: '2026-12-07',
    endDate: '2026-12-13',
  });
  assert.deepEqual(resolveDateRange('this_month', null, null, ref), {
    preset: 'this_month',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
  });
  assert.deepEqual(resolveDateRange('previous_month', null, null, ref), {
    preset: 'previous_month',
    startDate: '2026-11-01',
    endDate: '2026-11-30',
  });
});

test('Analytics API & Smart Suggestions engine compute real insights and handle insufficient history safely', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-analytics-test-'));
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
    const body = await res.json().catch(() => null);
    if (body?.csrfToken) csrfToken = body.csrfToken;
    return { status: res.status, body };
  };

  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Analyst', email: 'analyst@local.in', password: 'Password123!' }),
  });

  // 1. Empty history suggestions check
  const emptySug = await req('/api/suggestions');
  assert.equal(emptySug.status, 200);
  assert.equal(emptySug.body.data.suggestions[0].id, 'insufficient-no-transactions');

  const cats = (await req('/api/categories')).body.data;
  const salaryCat = cats.find((c) => c.name === 'Salary');
  const shoppingCat = cats.find((c) => c.name === 'Shopping');
  const billsCat = cats.find((c) => c.name === 'Bills');

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentDate = formatLocalDate(now);
  const prevMonthDate = formatLocalDate(new Date(now.getFullYear(), now.getMonth() - 1, 10));

  // Previous month: high income ₹40,000, low shopping ₹1,000, recurring Broadband ₹999
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 4000000,
      categoryId: salaryCat.id,
      description: 'Salary',
      paymentMethod: 'Bank transfer',
      transactionDate: prevMonthDate,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 100000,
      categoryId: shoppingCat.id,
      description: 'Clothing',
      paymentMethod: 'UPI',
      transactionDate: prevMonthDate,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 99900,
      categoryId: billsCat.id,
      description: 'Fiber Broadband',
      paymentMethod: 'UPI',
      transactionDate: prevMonthDate,
    }),
  });

  // Current month: income ₹10,000, Shopping ₹12,000 (spike + deficit + high share), Broadband ₹999
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 1000000,
      categoryId: salaryCat.id,
      description: 'Part-time',
      paymentMethod: 'Bank transfer',
      transactionDate: currentDate,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 1200000,
      categoryId: shoppingCat.id,
      description: 'Electronics',
      paymentMethod: 'Credit card',
      transactionDate: currentDate,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 99900,
      categoryId: billsCat.id,
      description: 'Fiber Broadband',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    }),
  });

  // Set Shopping budget ₹10,000 so it's exceeded too
  await req('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: shoppingCat.id,
      month: currentMonth,
      limitPaise: 1000000,
    }),
  });

  // Analytics endpoints
  const annualRes = await req(`/api/analytics/monthly?year=${now.getFullYear()}`);
  assert.equal(annualRes.status, 200);
  assert.equal(annualRes.body.data.annualOverview.months.length, 12);
  assert.equal(annualRes.body.data.annualOverview.totalIncomePaise >= 1000000, true);
  assert.equal(annualRes.body.data.monthOverMonth.hasPreviousData, true);

  const catAnalyticsRes = await req(`/api/analytics/categories?month=${currentMonth}`);
  assert.equal(catAnalyticsRes.status, 200);
  assert.equal(catAnalyticsRes.body.data.highestCategory.categoryName, 'Shopping');

  // Smart suggestions check
  const sugRes = await req('/api/suggestions');
  assert.equal(sugRes.status, 200);
  const ids = new Set(sugRes.body.data.suggestions.map((s) => s.id));
  assert.ok(ids.has('deficit-current-month'));
  assert.ok(ids.has(`category-spike-${shoppingCat.id}`));
  assert.ok(ids.has('high-shopping-share'));
  assert.ok(ids.has('savings-decrease'));
  assert.ok(ids.has('recurring-expenses-review'));
  assert.ok(sugRes.body.data.suggestions.some((s) => s.id.startsWith('budget-limit-')));
});
