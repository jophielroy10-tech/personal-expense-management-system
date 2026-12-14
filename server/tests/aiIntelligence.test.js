import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import {
  sanitizeFinancialSnapshotForLlm,
  setCustomLlmHandler,
} from '../src/services/aiService.js';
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
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      if (body?.csrfToken) csrfToken = body.csrfToken;
      return { status: res.status, body };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, buffer: buf, headers: res.headers };
  };
}

test('AI Financial Intelligence: auth guards, predictions, budget approvals, alerts deduplication, multi-turn chat, and fallback', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-ai-test-'));
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    setCustomLlmHandler(null);
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const req = createClient(`http://127.0.0.1:${port}`);

  // 1. All AI routes reject unauthenticated access
  for (const endpoint of [
    '/api/ai/status',
    '/api/ai/advisor',
    '/api/ai/predictions',
    '/api/ai/budget-recommendations',
    '/api/ai/alerts',
    '/api/ai/chat/sessions',
  ]) {
    const unauth = await req(endpoint);
    assert.equal(unauth.status, 401, `Expected 401 for ${endpoint}`);
  }

  // Setup local account
  await req('/api/auth/status');
  await req('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Private User',
      email: 'private-pii@local.in',
      password: 'Password123!',
    }),
  });

  // 2. Insufficient history checks (empty ledger never fabricates predictions)
  const emptyAdvisor = await req('/api/ai/advisor?preset=this_month');
  assert.equal(emptyAdvisor.status, 200);
  assert.equal(emptyAdvisor.body.data.analysis.hasData, false);
  assert.equal(emptyAdvisor.body.data.predictions.endOfMonthForecast.hasSufficientData, false);
  assert.equal(emptyAdvisor.body.data.predictions.nextMonthForecast.hasSufficientData, false);

  // Seed multi-month realistic INR records
  const cats = (await req('/api/categories')).body.data;
  const salaryCat = cats.find((c) => c.name === 'Salary');
  const foodCat = cats.find((c) => c.name === 'Food');
  const shoppingCat = cats.find((c) => c.name === 'Shopping');
  const billsCat = cats.find((c) => c.name === 'Bills');

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentDate = formatLocalDate(now);
  const prevDateObj = new Date(now.getFullYear(), now.getMonth() - 1, 12);
  const prevDate = formatLocalDate(prevDateObj);
  const twoMonthsAgoObj = new Date(now.getFullYear(), now.getMonth() - 2, 12);
  const twoMonthsAgoDate = formatLocalDate(twoMonthsAgoObj);

  const addTx = async (payload) => {
    const r = await req('/api/transactions', { method: 'POST', body: JSON.stringify(payload) });
    assert.equal(r.status, 201);
  };

  // Month -2
  await addTx({
    type: 'income',
    amountPaise: 5000000,
    categoryId: salaryCat.id,
    description: 'Salary',
    paymentMethod: 'Bank transfer',
    transactionDate: twoMonthsAgoDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 400000,
    categoryId: foodCat.id,
    description: 'Groceries',
    paymentMethod: 'UPI',
    transactionDate: twoMonthsAgoDate,
  });

  // Month -1
  await addTx({
    type: 'income',
    amountPaise: 5000000,
    categoryId: salaryCat.id,
    description: 'Salary',
    paymentMethod: 'Bank transfer',
    transactionDate: prevDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 300000,
    categoryId: foodCat.id,
    description: 'Food Month -1',
    paymentMethod: 'UPI',
    transactionDate: prevDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 100000,
    categoryId: shoppingCat.id,
    description: 'Clothing',
    paymentMethod: 'Credit card',
    transactionDate: prevDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 99900,
    categoryId: billsCat.id,
    description: 'Fiber Internet',
    paymentMethod: 'UPI',
    transactionDate: prevDate,
  });

  // Current Month: Food ₹8,000 + repeated ₹200 Coffee (x3) + Shopping ₹4,000 + recurring Fiber Internet ₹999
  await addTx({
    type: 'income',
    amountPaise: 5500000,
    categoryId: salaryCat.id,
    description: 'Salary',
    paymentMethod: 'Bank transfer',
    transactionDate: currentDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 800000,
    categoryId: foodCat.id,
    description: 'Supermarket & Dining',
    paymentMethod: 'UPI',
    transactionDate: currentDate,
  });
  for (let i = 0; i < 3; i += 1) {
    await addTx({
      type: 'expense',
      amountPaise: 20000,
      categoryId: foodCat.id,
      description: 'Daily Coffee',
      paymentMethod: 'UPI',
      transactionDate: currentDate,
    });
  }
  await addTx({
    type: 'expense',
    amountPaise: 400000,
    categoryId: shoppingCat.id,
    description: 'Shoes & Gadgets',
    paymentMethod: 'Credit card',
    transactionDate: currentDate,
  });
  await addTx({
    type: 'expense',
    amountPaise: 99900,
    categoryId: billsCat.id,
    description: 'Fiber Internet',
    paymentMethod: 'UPI',
    transactionDate: currentDate,
  });

  // Food budget ₹5,000 (exceeded since ₹8,600 spent!)
  await req('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: currentMonth,
      limitPaise: 500000,
    }),
  });

  // Savings goal falling behind (tight target date)
  const soonDate = formatLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 10));
  await req('/api/goals', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Emergency fund',
      targetAmountPaise: 10000000, // ₹1,00,000
      currentAmountPaise: 1000000, // ₹10,000
      targetDate: soonDate,
    }),
  });

  // 3. Verify AI Advisor overview, spending analysis, predictions & PII sanitization
  const advisorRes = await req('/api/ai/advisor?preset=this_month');
  assert.equal(advisorRes.status, 200);
  const { analysis, predictions, budgetAdvice, alerts } = advisorRes.body.data;

  assert.equal(analysis.hasData, true);
  assert.equal(analysis.totals.periodExpensesPaise, 1359900); // 8000 + 600 + 4000 + 999 = 13,599
  assert.ok(analysis.spendingPatterns.some((p) => p.type === 'repeated_small_expense'));
  assert.ok(analysis.spendingPatterns.some((p) => p.type === 'unusual_increase'));
  assert.ok(analysis.recurringExpenses.some((r) => r.sampleDesc === 'Fiber Internet'));
  assert.equal(analysis.goalIntelligence[0].isFallingBehind, true);

  assert.equal(predictions.isEstimate, true);
  assert.equal(predictions.endOfMonthForecast.hasSufficientData, true);
  assert.equal(predictions.nextMonthForecast.hasSufficientData, true);
  assert.ok(predictions.categoriesLikelyToExceed.some((c) => c.categoryName === 'Food'));

  // PII sanitization check
  const sanitized = sanitizeFinancialSnapshotForLlm({ analysis, predictions, budgetAdvice });
  const serialized = JSON.stringify(sanitized);
  assert.equal(serialized.includes('private-pii@local.in'), false);
  assert.equal(serialized.includes('Private User'), false);

  // 4. Smart Budget Advisor requires explicit user approval before modifying DB
  const unconfirmedApply = await req('/api/ai/budget-recommendations/apply', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: currentMonth,
      limitPaise: 900000,
      confirmed: false,
    }),
  });
  assert.equal(unconfirmedApply.status, 400);

  const confirmedApply = await req('/api/ai/budget-recommendations/apply', {
    method: 'POST',
    body: JSON.stringify({
      categoryId: foodCat.id,
      month: currentMonth,
      limitPaise: 900000,
      confirmed: true,
    }),
  });
  assert.equal(confirmedApply.status, 200);
  assert.equal(confirmedApply.body.data.limitPaise, 900000);

  // 5. Smart Alerts deduplication + read/dismiss (two consecutive syncs must produce identical alert count)
  const alertsSync1 = await req('/api/ai/alerts');
  const alertsSync2 = await req('/api/ai/alerts');
  assert.ok(alertsSync1.body.data.alerts.length > 0);
  assert.equal(alertsSync2.body.data.alerts.length, alertsSync1.body.data.alerts.length);
  const firstAlertId = alertsSync2.body.data.alerts[0].id;
  assert.equal((await req(`/api/ai/alerts/${firstAlertId}/read`, { method: 'PATCH' })).status, 200);
  assert.equal((await req(`/api/ai/alerts/${firstAlertId}/dismiss`, { method: 'PATCH' })).status, 200);

  // 6. AI Chat Assistant with real SQLite tools and multi-turn conversation memory
  const turn1 = await req('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'How much did I spend on Food this month?' }),
  });
  assert.equal(turn1.status, 201);
  const sessionId = turn1.body.data.session.id;
  assert.match(turn1.body.data.assistantMessage.content, /8,600/);

  // Follow-up remembers Food category from conversation history!
  const turn2 = await req('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ sessionId, message: 'What about last month?' }),
  });
  assert.equal(turn2.status, 201);
  assert.match(turn2.body.data.assistantMessage.content, /3,000/);

  const turn3 = await req('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ sessionId, message: 'Predict my expenses for next month.' }),
  });
  assert.equal(turn3.status, 201);
  assert.match(turn3.body.data.assistantMessage.content, /estimate/i);

  const historyRes = await req(`/api/ai/chat/sessions/${sessionId}`);
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.body.data.messages.length, 6);

  // 7. External LLM integration & graceful fallback on error
  setCustomLlmHandler(async () => ({
    providerMode: 'gemini',
    model: 'gemini-3.8-flash',
    text: JSON.stringify({
      headline: 'Mocked Gemini Financial Headline',
      summary: 'Grounded summary based on verified SQLite INR metrics.',
      highlights: ['Food is the top spending category this month.'],
    }),
  }));
  const llmOk = await req('/api/ai/advisor?preset=this_month');
  assert.equal(llmOk.status, 200);
  assert.equal(llmOk.body.data.executiveSummary.providerMode, 'gemini');
  assert.equal(llmOk.body.data.executiveSummary.headline, 'Mocked Gemini Financial Headline');

  // Force LLM failure -> must gracefully fall back to deterministic engine without failing
  setCustomLlmHandler(async () => {
    throw new Error('Simulated provider outage');
  });
  const llmFallback = await req('/api/ai/advisor?preset=this_month');
  assert.equal(llmFallback.status, 200);
  assert.equal(llmFallback.body.data.executiveSummary.providerMode, 'local-fallback');
  assert.equal(llmFallback.body.data.executiveSummary.fallbackUsed, true);

  // 8. AI-integrated PDF generation across custom date range & annual scope
  const customPdf = await req(
    `/api/reports/pdf?preset=custom&startDate=${prevDate}&endDate=${currentDate}`
  );
  assert.equal(customPdf.status, 200);
  assert.equal(customPdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
});
