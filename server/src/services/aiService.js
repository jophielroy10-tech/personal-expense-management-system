import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { formatINR } from '../utils/currencyUtils.js';

let customLlmOverride = null;

export function setCustomLlmHandler(handler) {
  customLlmOverride = handler;
}

export function getAiProviderStatus() {
  if (customLlmOverride) {
    return {
      configuredProvider: 'custom-test',
      activeModel: 'test-model',
      hasApiKey: true,
    };
  }

  if (env.AI_PROVIDER === 'fallback') {
    return {
      configuredProvider: 'fallback',
      activeModel: 'local-deterministic-engine',
      hasApiKey: false,
    };
  }

  if ((env.AI_PROVIDER === 'gemini' || env.AI_PROVIDER === 'auto') && env.GEMINI_API_KEY) {
    return {
      configuredProvider: 'gemini',
      activeModel: env.GEMINI_MODEL,
      hasApiKey: true,
    };
  }

  if ((env.AI_PROVIDER === 'openai' || env.AI_PROVIDER === 'auto') && env.OPENAI_API_KEY) {
    return {
      configuredProvider: 'openai',
      activeModel: env.OPENAI_MODEL,
      hasApiKey: true,
    };
  }

  return {
    configuredProvider: 'fallback',
    activeModel: 'local-deterministic-engine',
    hasApiKey: false,
  };
}

function withTimeout(promise, timeoutMs) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`AI request timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function invokeGemini({ systemInstruction, userPrompt, responseFormat = null }) {
  const client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const payload = {
    model: env.GEMINI_MODEL,
    system_instruction: systemInstruction,
    input: userPrompt,
    store: false,
  };
  if (responseFormat) {
    payload.response_format = responseFormat;
  }

  const interaction = await withTimeout(client.interactions.create(payload), env.AI_TIMEOUT_MS);
  const text = interaction?.output_text;
  if (!text || typeof text !== 'string') {
    throw new Error('Gemini returned an empty response.');
  }
  return text.trim();
}

async function invokeOpenAi({ systemInstruction, userPrompt, expectJson = false }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);

  try {
    const response = await fetch(`${env.OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.2,
        ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI provider error (${response.status})`);
    }
    const json = await response.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content || typeof content !== 'string') {
      throw new Error('OpenAI provider returned an empty response.');
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}

async function callConfiguredLlm({ systemInstruction, userPrompt, responseFormat = null, expectJson = false }) {
  if (customLlmOverride) {
    return customLlmOverride({ systemInstruction, userPrompt, responseFormat, expectJson });
  }

  const status = getAiProviderStatus();
  if (status.configuredProvider === 'gemini') {
    return {
      providerMode: 'gemini',
      model: status.activeModel,
      text: await invokeGemini({ systemInstruction, userPrompt, responseFormat }),
    };
  }
  if (status.configuredProvider === 'openai') {
    return {
      providerMode: 'openai',
      model: status.activeModel,
      text: await invokeOpenAi({ systemInstruction, userPrompt, expectJson }),
    };
  }
  return null;
}

/**
 * Strips PII and exposes only aggregated INR metrics to external LLM providers.
 */
export function sanitizeFinancialSnapshotForLlm({ analysis, predictions, budgetAdvice }) {
  return {
    currency: 'INR',
    dateRange: analysis.scope.label,
    activeMonth: analysis.scope.activeMonth,
    totalsInRupees: {
      periodIncome: formatINR(analysis.totals.periodIncomePaise),
      periodExpenses: formatINR(analysis.totals.periodExpensesPaise),
      periodNetSavings: formatINR(analysis.totals.periodNetSavingsPaise),
      savingsRatePercent: analysis.totals.periodSavingsRate,
      expenseRatePercent: analysis.totals.periodExpenseRate,
      dailyAverageSpend: formatINR(analysis.totals.dailyAverageSpendingPaise),
      monthlyIncome: formatINR(analysis.totals.monthlyIncomePaise),
      monthlyExpenses: formatINR(analysis.totals.monthlyExpensesPaise),
    },
    remainingBudget: {
      configured: analysis.remainingBudget.hasBudgetConfigured,
      totalBudget: formatINR(analysis.remainingBudget.totalBudget),
      spent: formatINR(analysis.remainingBudget.totalExpenses),
      remaining: formatINR(analysis.remainingBudget.remainingBudget),
      usagePercent: analysis.remainingBudget.budgetUsagePercentage,
      exceeded: analysis.remainingBudget.isBudgetExceeded,
      exceededBy: formatINR(analysis.remainingBudget.exceededAmount),
    },
    topExpenseCategories: (analysis.categoryBreakdown || []).slice(0, 6).map((c) => ({
      category: c.categoryName,
      spent: formatINR(c.totalPaise),
      sharePercent: c.percentage,
    })),
    monthComparison: {
      previousMonth: analysis.monthComparison.previousMonth,
      hasPreviousData: analysis.monthComparison.hasPreviousData,
      incomeDelta: formatINR(analysis.monthComparison.incomeDeltaPaise),
      expenseDelta: formatINR(analysis.monthComparison.expenseDeltaPaise),
      savingsDelta: formatINR(analysis.monthComparison.savingsDeltaPaise),
    },
    predictions: {
      endOfMonthHasData: predictions?.endOfMonthForecast?.hasSufficientData || false,
      estimatedEndOfMonth: predictions?.endOfMonthForecast?.predictedTotalPaise
        ? formatINR(predictions.endOfMonthForecast.predictedTotalPaise)
        : null,
      nextMonthHasData: predictions?.nextMonthForecast?.hasSufficientData || false,
      estimatedNextMonth: predictions?.nextMonthForecast?.predictedExpensesPaise
        ? formatINR(predictions.nextMonthForecast.predictedExpensesPaise)
        : null,
    },
    goalsCount: (analysis.goalIntelligence || []).length,
    budgetsEvaluatedCount: (budgetAdvice?.evaluations || []).length,
  };
}

function buildDeterministicExecutiveSummary({ analysis, predictions, budgetAdvice }) {
  if (!analysis.hasData) {
    return {
      headline: 'No financial transactions recorded yet',
      summary:
        'Start logging income and expenses to unlock personalized spending pattern detection, forecasting estimates, and budget pacing insights.',
      highlights: [
        'All AI insights are grounded strictly in your actual SQLite records.',
        'Default income and expense categories are already configured and ready.',
      ],
      providerMode: 'local-fallback',
      model: 'local-deterministic-engine',
      fallbackUsed: false,
    };
  }

  const topCat = analysis.categoryBreakdown?.[0];
  const highlights = [];

  if (analysis.totals.periodIncomePaise > 0) {
    highlights.push(
      `Savings rate for ${analysis.scope.label} is ${analysis.totals.periodSavingsRate}% (net ${formatINR(
        analysis.totals.periodNetSavingsPaise
      )}).`
    );
  } else {
    highlights.push(
      `Recorded ${formatINR(analysis.totals.periodExpensesPaise)} in expenses for ${analysis.scope.label} with no income entries yet.`
    );
  }

  if (topCat) {
    highlights.push(
      `Top expense driver is ${topCat.categoryName} at ${formatINR(topCat.totalPaise)} (${topCat.percentage}% of period spend).`
    );
  }

  if (analysis.remainingBudget.hasBudgetConfigured) {
    highlights.push(
      analysis.remainingBudget.isBudgetExceeded
        ? `Monthly budget for ${analysis.remainingBudget.month} is exceeded by ${formatINR(
            analysis.remainingBudget.exceededAmount
          )}.`
        : `${formatINR(analysis.remainingBudget.remainingBudget)} remaining in ${
            analysis.remainingBudget.month
          } budget (safe pace: ${formatINR(budgetAdvice?.safeDailyAllowancePaise || 0)}/day).`
    );
  }

  if (predictions?.endOfMonthForecast?.hasSufficientData) {
    highlights.push(
      `Estimated month-end spending is ${formatINR(
        predictions.endOfMonthForecast.predictedTotalPaise
      )} (estimate, not guaranteed).`
    );
  }

  const netPositive = analysis.totals.periodNetSavingsPaise >= 0;
  const summary = netPositive
    ? `For ${analysis.scope.label}, total income is ${formatINR(
        analysis.totals.periodIncomePaise
      )} against ${formatINR(
        analysis.totals.periodExpensesPaise
      )} in expenses, leaving a net surplus of ${formatINR(
        analysis.totals.periodNetSavingsPaise
      )} (${analysis.totals.periodSavingsRate}% savings rate).`
    : `For ${analysis.scope.label}, expenses (${formatINR(
        analysis.totals.periodExpensesPaise
      )}) exceeded income (${formatINR(
        analysis.totals.periodIncomePaise
      )}) by ${formatINR(
        Math.abs(analysis.totals.periodNetSavingsPaise)
      )}. Prioritizing discretionary reductions is recommended.`;

  return {
    headline: netPositive
      ? `${analysis.totals.periodSavingsRate}% Net Savings Rate in ${analysis.scope.label}`
      : `Spending Deficit Detected in ${analysis.scope.label}`,
    summary,
    highlights,
    providerMode: 'local-fallback',
    model: 'local-deterministic-engine',
    fallbackUsed: false,
  };
}

export async function generateExecutiveSummary({
  analysis,
  predictions,
  budgetAdvice,
  includeLlm = true,
}) {
  const deterministic = buildDeterministicExecutiveSummary({ analysis, predictions, budgetAdvice });

  if (!includeLlm || !analysis.hasData) {
    return deterministic;
  }

  const status = getAiProviderStatus();
  if (!status.hasApiKey) {
    return deterministic;
  }

  const sanitized = sanitizeFinancialSnapshotForLlm({ analysis, predictions, budgetAdvice });
  const systemInstruction =
    'You are an accurate personal finance analyst for an Indian Rupee (INR) ledger. ' +
    'Use ONLY the exact numbers provided in the JSON snapshot. Never invent figures, never guarantee returns, ' +
    'and never recommend stocks or external financial products. Distinguish estimates clearly from actuals.';

  const userPrompt =
    `Summarize this financial snapshot concisely in JSON with keys "headline" (string), "summary" (2 sentences max), ` +
    `and "highlights" (array of 3 short strings):\n${JSON.stringify(sanitized)}`;

  const responseFormat = {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      summary: { type: 'string' },
      highlights: { type: 'array', items: { type: 'string' } },
    },
    required: ['headline', 'summary', 'highlights'],
  };

  try {
    const llmRes = await callConfiguredLlm({
      systemInstruction,
      userPrompt,
      responseFormat,
      expectJson: true,
    });
    if (!llmRes) return deterministic;

    const parsed = JSON.parse(llmRes.text);
    if (!parsed?.headline || !parsed?.summary || !Array.isArray(parsed?.highlights)) {
      return { ...deterministic, fallbackUsed: true };
    }

    return {
      headline: String(parsed.headline),
      summary: String(parsed.summary),
      highlights: parsed.highlights.slice(0, 4).map(String),
      providerMode: llmRes.providerMode,
      model: llmRes.model,
      fallbackUsed: false,
    };
  } catch {
    return {
      ...deterministic,
      fallbackUsed: true,
    };
  }
}

export async function generateLlmChatAnswer({
  question,
  conversationHistory = [],
  groundedFacts,
  deterministicAnswer,
}) {
  const status = getAiProviderStatus();
  if (!status.hasApiKey) {
    return {
      answer: deterministicAnswer,
      providerMode: 'local-fallback',
      model: status.activeModel,
      fallbackUsed: false,
    };
  }

  const systemInstruction =
    'You are the built-in AI Financial Assistant for a personal INR expense & savings manager. ' +
    'Strictly use ONLY the verified SQLite figures in groundedFacts. Never invent transactions or numbers, ' +
    'never guarantee investment returns, and clearly distinguish statistical estimates from actual figures. ' +
    'Be concise, helpful, and cite exact INR amounts from groundedFacts.';

  const recentTurns = conversationHistory
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const userPrompt = [
    recentTurns ? `Recent conversation:\n${recentTurns}\n` : '',
    `Verified SQLite Financial Data:\n${JSON.stringify(groundedFacts)}\n`,
    `User Question: ${question}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const llmRes = await callConfiguredLlm({ systemInstruction, userPrompt });
    if (!llmRes || !llmRes.text) {
      return {
        answer: deterministicAnswer,
        providerMode: 'local-fallback',
        model: 'local-deterministic-engine',
        fallbackUsed: true,
      };
    }

    return {
      answer: llmRes.text,
      providerMode: llmRes.providerMode,
      model: llmRes.model,
      fallbackUsed: false,
    };
  } catch {
    return {
      answer: deterministicAnswer,
      providerMode: 'local-fallback',
      model: 'local-deterministic-engine',
      fallbackUsed: true,
    };
  }
}

export async function checkAiConnectivity() {
  const status = getAiProviderStatus();
  if (!status.hasApiKey) {
    return {
      connected: false,
      providerMode: 'local-fallback',
      model: status.activeModel,
      message: 'No external AI API key configured in server/.env. Local analytical fallback is active.',
    };
  }

  try {
    const llmRes = await callConfiguredLlm({
      systemInstruction: 'Reply with OK.',
      userPrompt: 'Connectivity ping. Reply with OK.',
    });
    return {
      connected: Boolean(llmRes?.text),
      providerMode: llmRes?.providerMode || status.configuredProvider,
      model: llmRes?.model || status.activeModel,
      message: 'Connected to AI provider successfully.',
    };
  } catch (err) {
    return {
      connected: false,
      providerMode: 'local-fallback',
      model: status.activeModel,
      message: `AI provider unavailable (${err.message}). Using local analytical fallback.`,
    };
  }
}
