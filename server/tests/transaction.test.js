import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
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

test('Transactions & Categories: income/expense CRUD, custom categories, search, date/category filters, and validation', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-tx-test-'));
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
  const req = createClient(`http://127.0.0.1:${port}`);

  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test User', email: 'test@local.in', password: 'Password123!' }),
  });

  const catsRes = await req('/api/categories');
  const categories = catsRes.body.data;
  const salaryCat = categories.find((c) => c.type === 'income' && c.name === 'Salary');
  const foodCat = categories.find((c) => c.type === 'expense' && c.name === 'Food');
  const travelCat = categories.find((c) => c.type === 'expense' && c.name === 'Transportation');

  assert.ok(salaryCat);
  assert.ok(foodCat);
  assert.ok(travelCat);

  // Create custom category and verify duplicate rejection
  const customCatRes = await req('/api/categories', {
    method: 'POST',
    body: JSON.stringify({ name: 'Dividends', type: 'income' }),
  });
  assert.equal(customCatRes.status, 201);
  const dividendsCat = customCatRes.body.data;

  const dupCatRes = await req('/api/categories', {
    method: 'POST',
    body: JSON.stringify({ name: 'dividends ', type: 'income' }),
  });
  assert.equal(dupCatRes.status, 409);

  const today = formatLocalDate(new Date());
  const prevMonthDateObj = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15);
  const prevMonthDate = formatLocalDate(prevMonthDateObj);

  // Invalid inputs: negative paise, float paise, category type mismatch, invalid ISO date
  const floatAmount = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 100.5,
      categoryId: salaryCat.id,
      description: 'Invalid float',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  assert.equal(floatAmount.status, 400);

  const mismatchRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 50000,
      categoryId: salaryCat.id,
      description: 'Wrong category type',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  assert.equal(mismatchRes.status, 400);

  const badDateRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 50000,
      categoryId: foodCat.id,
      description: 'Bad date',
      paymentMethod: 'Cash',
      transactionDate: '2026-02-30',
    }),
  });
  assert.equal(badDateRes.status, 400);

  // Add income (₹50,000 = 5000000 paise) and custom income (₹2,500 = 250000 paise)
  const addIncomeRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 5000000,
      categoryId: salaryCat.id,
      description: 'Monthly Salary',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  assert.equal(addIncomeRes.status, 201);
  const incomeId = addIncomeRes.body.data.id;

  const addPrevIncomeRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 250000,
      categoryId: dividendsCat.id,
      description: 'Quarterly Payout',
      paymentMethod: 'Bank transfer',
      transactionDate: prevMonthDate,
    }),
  });
  assert.equal(addPrevIncomeRes.status, 201);

  // Edit income
  const editIncomeRes = await req(`/api/transactions/${incomeId}`, {
    method: 'PUT',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 5500000,
      categoryId: salaryCat.id,
      description: 'Updated Monthly Salary',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  assert.equal(editIncomeRes.status, 200);
  assert.equal(editIncomeRes.body.data.amountPaise, 5500000);

  // Add expenses
  const addFoodRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 120000,
      categoryId: foodCat.id,
      description: 'Weekly groceries',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  assert.equal(addFoodRes.status, 201);
  const foodTxId = addFoodRes.body.data.id;

  const addTravelRes = await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 45000,
      categoryId: travelCat.id,
      description: 'Metro pass',
      paymentMethod: 'Debit card',
      transactionDate: today,
    }),
  });
  assert.equal(addTravelRes.status, 201);

  // Edit expense
  const editFoodRes = await req(`/api/transactions/${foodTxId}`, {
    method: 'PUT',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 150000,
      categoryId: foodCat.id,
      description: 'Monthly groceries',
      paymentMethod: 'Credit card',
      transactionDate: today,
    }),
  });
  assert.equal(editFoodRes.status, 200);
  assert.equal(editFoodRes.body.data.amountPaise, 150000);

  // Filter by category
  const foodFilterRes = await req(`/api/transactions?type=expense&categoryId=${foodCat.id}`);
  assert.equal(foodFilterRes.status, 200);
  assert.equal(foodFilterRes.body.data.items.length, 1);
  assert.equal(foodFilterRes.body.data.items[0].description, 'Monthly groceries');

  // Filter by search
  const searchRes = await req('/api/transactions?search=Metro');
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.data.items.length, 1);

  // Filter by date presets: today, this_month, previous_month, custom
  const todayRes = await req('/api/transactions?preset=today');
  assert.equal(todayRes.status, 200);
  assert.equal(todayRes.body.data.items.length, 3);

  const prevMonthRes = await req('/api/transactions?preset=previous_month');
  assert.equal(prevMonthRes.status, 200);
  assert.equal(prevMonthRes.body.data.items.length, 1);
  assert.equal(prevMonthRes.body.data.items[0].description, 'Quarterly Payout');

  const customRes = await req(
    `/api/transactions?preset=custom&startDate=${prevMonthDate}&endDate=${today}`
  );
  assert.equal(customRes.status, 200);
  assert.equal(customRes.body.data.items.length, 4);

  // Delete expense and income
  const delFoodRes = await req(`/api/transactions/${foodTxId}`, { method: 'DELETE' });
  assert.equal(delFoodRes.status, 200);

  const delIncomeRes = await req(`/api/transactions/${incomeId}`, { method: 'DELETE' });
  assert.equal(delIncomeRes.status, 200);

  const remaining = await req('/api/transactions?preset=today');
  assert.equal(remaining.body.data.items.length, 1);
});

test('Budgets & Savings Goals: category limits, warning thresholds, goal contributions, and no cash-flow double counting', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-budget-goal-test-'));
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
  const req = createClient(`http://127.0.0.1:${port}`);

  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Planner', email: 'planner@local.in', password: 'Password123!' }),
  });

  const catsRes = await req('/api/categories');
  const salaryCat = catsRes.body.data.find((c) => c.type === 'income' && c.name === 'Salary');
  const foodCat = catsRes.body.data.find((c) => c.type === 'expense' && c.name === 'Food');
  const shoppingCat = catsRes.body.data.find((c) => c.type === 'expense' && c.name === 'Shopping');

  const today = formatLocalDate(new Date());
  const currentMonth = today.slice(0, 7);

  // Configure custom thresholds: 70% warning, 85% critical
  const threshRes = await req('/api/budgets/thresholds', {
    method: 'PUT',
    body: JSON.stringify({ warningPct: 70, criticalPct: 85 }),
  });
  assert.equal(threshRes.status, 200);
  assert.equal(threshRes.body.data.warningPct, 70);

  // Create Food budget ₹5,000 (500000 paise) and Shopping budget ₹2,000 (200000 paise)
  const foodBudgetRes = await req('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: currentMonth,
      limitPaise: 500000,
    }),
  });
  assert.equal(foodBudgetRes.status, 201);
  const foodBudgetId = foodBudgetRes.body.data.id;

  const shopBudgetRes = await req('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: shoppingCat.id,
      month: currentMonth,
      limitPaise: 200000,
    }),
  });
  assert.equal(shopBudgetRes.status, 201);
  const shopBudgetId = shopBudgetRes.body.data.id;

  // Duplicate budget rejected
  const dupBudgetRes = await req('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: currentMonth,
      limitPaise: 600000,
    }),
  });
  assert.equal(dupBudgetRes.status, 409);

  // Record ₹50,000 income, ₹3,800 Food expense (76% -> warning), ₹2,500 Shopping (125% -> exceeded)
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'income',
      amountPaise: 5000000,
      categoryId: salaryCat.id,
      description: 'Salary',
      paymentMethod: 'Bank transfer',
      transactionDate: today,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 380000,
      categoryId: foodCat.id,
      description: 'Supermarket',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  await req('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 250000,
      categoryId: shoppingCat.id,
      description: 'Sneakers',
      paymentMethod: 'Credit card',
      transactionDate: today,
    }),
  });

  const budgetsList = await req(`/api/budgets?month=${currentMonth}`);
  assert.equal(budgetsList.status, 200);
  const foodRow = budgetsList.body.data.budgets.find((b) => b.id === foodBudgetId);
  const shopRow = budgetsList.body.data.budgets.find((b) => b.id === shopBudgetId);
  assert.equal(foodRow.spentPaise, 380000);
  assert.equal(foodRow.remainingPaise, 120000);
  assert.equal(foodRow.percentageUsed, 76);
  assert.equal(foodRow.alertLevel, 'warning');
  assert.equal(shopRow.alertLevel, 'exceeded');

  // Edit & delete budget
  const editBudgetRes = await req(`/api/budgets/${foodBudgetId}`, {
    method: 'PUT',
    body: JSON.stringify({ limitPaise: 380000 }),
  });
  assert.equal(editBudgetRes.status, 200);
  assert.equal(editBudgetRes.body.data.alertLevel, 'reached');

  const delShopBudget = await req(`/api/budgets/${shopBudgetId}`, { method: 'DELETE' });
  assert.equal(delShopBudget.status, 200);

  // Savings goals + contributions CRUD + cash-flow isolation check
  const goalRes = await req('/api/goals', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Laptop',
      targetAmountPaise: 1000000, // ₹10,000
      currentAmountPaise: 200000, // ₹2,000 initial
      targetDate: today,
      description: 'Workstation upgrade',
    }),
  });
  assert.equal(goalRes.status, 201);
  const goalId = goalRes.body.data.id;
  assert.equal(goalRes.body.data.progressPct, 20);

  // Add contribution ₹8,000 -> completes goal (100%)
  const addContribRes = await req(`/api/goals/${goalId}/contributions`, {
    method: 'POST',
    body: JSON.stringify({
      amountPaise: 800000,
      contributionDate: today,
      note: 'Bonus allocation',
    }),
  });
  assert.equal(addContribRes.status, 201);
  const contribId = addContribRes.body.data.contribution.id;
  assert.equal(addContribRes.body.data.goal.status, 'completed');
  assert.equal(addContribRes.body.data.goal.progressPct, 100);

  // Edit contribution to ₹5,000 -> reverts status back to active (70%)
  const editContribRes = await req(`/api/goals/${goalId}/contributions/${contribId}`, {
    method: 'PUT',
    body: JSON.stringify({
      amountPaise: 500000,
      contributionDate: today,
      note: 'Adjusted allocation',
    }),
  });
  assert.equal(editContribRes.status, 200);
  assert.equal(editContribRes.body.data.goal.currentAmountPaise, 700000);
  assert.equal(editContribRes.body.data.goal.status, 'active');

  // Verify goal contributions did NOT double-count into income/expenses on dashboard
  const dashSummary = await req('/api/dashboard/summary?preset=this_month');
  assert.equal(dashSummary.body.data.summary.totalIncomePaise, 5000000);
  assert.equal(dashSummary.body.data.summary.totalExpensesPaise, 630000);

  // Delete contribution and goal
  const delContribRes = await req(`/api/goals/${goalId}/contributions/${contribId}`, {
    method: 'DELETE',
  });
  assert.equal(delContribRes.status, 200);
  assert.equal(delContribRes.body.data.goal.currentAmountPaise, 200000);

  const editGoalRes = await req(`/api/goals/${goalId}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: 'MacBook / Laptop',
      targetAmountPaise: 1200000,
      description: 'Updated target',
      status: 'paused',
    }),
  });
  assert.equal(editGoalRes.status, 200);
  assert.equal(editGoalRes.body.data.status, 'paused');

  const delGoalRes = await req(`/api/goals/${goalId}`, { method: 'DELETE' });
  assert.equal(delGoalRes.status, 200);
});
