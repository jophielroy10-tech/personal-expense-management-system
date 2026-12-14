import { analyzeUserFinances } from './financialAnalysisService.js';
import { generateExpensePredictions } from './predictionService.js';
import { generateBudgetRecommendations } from './budgetRecommendationService.js';
import { generateLlmChatAnswer } from './aiService.js';
import {
  addChatMessage,
  createChatSession,
  deleteChatSession,
  findChatSessionById,
  listChatMessages,
  listChatSessions,
} from '../repositories/aiRepository.js';
import { listCategoriesByUser } from '../repositories/categoryRepository.js';
import {
  getExpenseBreakdownByCategory,
  getSummaryTotals,
  findTransactions,
} from '../repositories/transactionRepository.js';
import { AppError } from '../middleware/errorMiddleware.js';
import { formatINR } from '../utils/currencyUtils.js';
import { getCurrentYearMonth, getMonthBounds } from '../utils/dateUtils.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getOffsetMonthKey(offsetMonths = 0) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function resolveRequestedMonthFromQuestion(questionLower, historyMessages = []) {
  if (/last month|previous month|prev month/.test(questionLower)) {
    return getOffsetMonthKey(-1);
  }
  if (/this month|current month/.test(questionLower)) {
    return getOffsetMonthKey(0);
  }

  const explicitYm = questionLower.match(/\b(20\d{2}-(0[1-9]|1[0-2]))\b/);
  if (explicitYm) {
    return explicitYm[1];
  }

  // Context carry-over for short follow-up questions
  if (/what about|and that|last one|same/.test(questionLower)) {
    const prevUserMsgs = historyMessages.filter((m) => m.role === 'user').slice(-2);
    for (const msg of prevUserMsgs.reverse()) {
      const mLower = msg.content.toLowerCase();
      if (/last month|previous month/.test(mLower)) return getOffsetMonthKey(-1);
    }
  }

  return getCurrentYearMonth();
}

function findMentionedCategory(questionLower, categories, historyMessages = []) {
  const sorted = [...categories].sort((a, b) => b.name.length - a.name.length);
  for (const cat of sorted) {
    const nameLower = cat.name.toLowerCase();
    if (questionLower.includes(nameLower)) {
      return cat;
    }
  }

  // Carry over category from recent user turns on follow-up questions
  if (/what about|last month|previous month|how much there|reduce it/.test(questionLower)) {
    const prevUserMsgs = historyMessages.filter((m) => m.role === 'user').slice(-3);
    for (const msg of prevUserMsgs.reverse()) {
      const mLower = msg.content.toLowerCase();
      for (const cat of sorted) {
        if (mLower.includes(cat.name.toLowerCase())) {
          return cat;
        }
      }
    }
  }

  return null;
}

/**
 * Predefined, parameterized SQLite data-retrieval tools (never executes unrestricted SQL).
 */
function runPredefinedFinancialTools(userId, question, historyMessages) {
  const q = question.toLowerCase();
  const targetMonth = resolveRequestedMonthFromQuestion(q, historyMessages);
  const [y, m] = targetMonth.split('-').map(Number);
  const monthBounds = getMonthBounds(y, m - 1);

  const userCategories = listCategoriesByUser(userId);
  const mentionedCategory = findMentionedCategory(q, userCategories, historyMessages);

  const analysis = analyzeUserFinances(userId, { month: targetMonth });
  const predictions = generateExpensePredictions(userId, getCurrentYearMonth());
  const budgetAdvice = generateBudgetRecommendations(userId, targetMonth);

  // Tool 1: Category-specific spend lookup
  let categoryToolResult = null;
  if (mentionedCategory) {
    const txItems = findTransactions({
      userId,
      categoryId: mentionedCategory.id,
      type: mentionedCategory.type,
      startDate: monthBounds.startDate,
      endDate: monthBounds.endDate,
      limit: 10,
      offset: 0,
    });
    const totals = getSummaryTotals({
      userId,
      startDate: monthBounds.startDate,
      endDate: monthBounds.endDate,
    });
    const catBreakdown = getExpenseBreakdownByCategory({
      userId,
      startDate: monthBounds.startDate,
      endDate: monthBounds.endDate,
    }).find((c) => c.categoryId === mentionedCategory.id);

    const categoryTotalPaise =
      mentionedCategory.type === 'expense'
        ? catBreakdown?.totalPaise || 0
        : txItems.reduce((s, t) => s + t.amountPaise, 0);

    const monthTotalForType =
      mentionedCategory.type === 'expense' ? totals.totalExpensesPaise : totals.totalIncomePaise;

    categoryToolResult = {
      categoryName: mentionedCategory.name,
      categoryType: mentionedCategory.type,
      month: targetMonth,
      totalPaise: categoryTotalPaise,
      totalFormatted: formatINR(categoryTotalPaise),
      sharePercent:
        monthTotalForType > 0
          ? Number(((categoryTotalPaise / monthTotalForType) * 100).toFixed(1))
          : 0,
      transactionCount: txItems.length,
      recentItems: txItems.slice(0, 5).map((tx) => ({
        date: tx.transactionDate,
        description: tx.description || tx.categoryName,
        amount: formatINR(tx.amountPaise),
      })),
    };
  }

  return {
    targetMonth,
    analysis,
    predictions,
    budgetAdvice,
    categoryToolResult,
  };
}

function buildGroundedResponsePayload(question, toolResults) {
  const q = question.toLowerCase();
  const { targetMonth, analysis, predictions, budgetAdvice, categoryToolResult } = toolResults;

  // 1. Specific category spending query (e.g., "How much did I spend on food this month?")
  if (
    categoryToolResult &&
    (/how much|spend|spent|total|on /.test(q) || /what about|last month/.test(q))
  ) {
    const c = categoryToolResult;
    const answer =
      c.transactionCount === 0
        ? `You have no ${c.categoryType} transactions recorded under ${c.categoryName} in ${c.month} (total: ${c.totalFormatted}).`
        : `In ${c.month}, you recorded ${c.transactionCount} ${c.categoryType} transaction(s) under ${c.categoryName}, totaling ${c.totalFormatted} (${c.sharePercent}% of your ${c.month} ${c.categoryType}s).`;

    return {
      answer,
      supportingData: {
        type: 'category_spend',
        month: c.month,
        metrics: [
          { label: `${c.categoryName} Total`, value: c.totalFormatted },
          { label: 'Share of Month', value: `${c.sharePercent}%` },
          { label: 'Transactions', value: String(c.transactionCount) },
        ],
        items: c.recentItems,
      },
      groundedFacts: categoryToolResult,
    };
  }

  // 2. Prediction query (e.g., "Predict my expenses for next month")
  if (/predict|forecast|estimate|next month|end of month|end-of-month/.test(q)) {
    const eom = predictions.endOfMonthForecast;
    const next = predictions.nextMonthForecast;

    const parts = [];
    const metrics = [];

    if (eom.hasSufficientData) {
      parts.push(
        `Estimated end-of-month expenses for ${eom.month}: ${formatINR(
          eom.predictedTotalPaise
        )} (range ${formatINR(eom.lowEstimatePaise)} – ${formatINR(
          eom.highEstimatePaise
        )}, based on ${formatINR(eom.spentSoFarPaise)} spent over ${eom.elapsedDays} day(s)).`
      );
      metrics.push({ label: `${eom.month} EOM Est.`, value: formatINR(eom.predictedTotalPaise) });
    } else {
      parts.push(`Month-end estimate unavailable: ${eom.reason}`);
    }

    if (next.hasSufficientData) {
      parts.push(
        `Estimated expenses for ${next.month}: ${formatINR(
          next.predictedExpensesPaise
        )} (${next.reason}).`
      );
      metrics.push({ label: `${next.month} Est.`, value: formatINR(next.predictedExpensesPaise) });
      if (next.estimatedPotentialSavingsPaise !== null) {
        metrics.push({
          label: 'Est. Potential Savings',
          value: formatINR(next.estimatedPotentialSavingsPaise),
        });
      }
    } else {
      parts.push(`Next-month forecast unavailable: ${next.reason}`);
    }

    parts.push('Note: Predictions are statistical estimates, not guaranteed outcomes.');

    return {
      answer: parts.join(' '),
      supportingData: {
        type: 'prediction',
        month: eom.month,
        isEstimate: true,
        metrics,
      },
      groundedFacts: { endOfMonthForecast: eom, nextMonthForecast: next },
    };
  }

  // 3. Budget status query (e.g., "Am I exceeding my monthly budget?")
  if (/budget|exceed|limit|remaining/.test(q)) {
    const rb = analysis.remainingBudget;
    let answer;
    if (!rb.hasBudgetConfigured) {
      answer = `No monthly budget is currently configured for ${rb.month}. You have spent ${formatINR(
        rb.totalExpenses
      )} in ${rb.month}. Set a budget on the Dashboard or Budgets page to track remaining capacity.`;
    } else if (rb.isBudgetExceeded) {
      answer = `Yes — your ${rb.month} expenses (${formatINR(
        rb.totalExpenses
      )}) exceed your ${formatINR(rb.totalBudget)} budget by ${formatINR(
        rb.exceededAmount
      )} (${rb.budgetUsagePercentage}% used).`;
    } else {
      answer = `No — you are within your ${rb.month} budget. You have spent ${formatINR(
        rb.totalExpenses
      )} out of ${formatINR(rb.totalBudget)} (${rb.budgetUsagePercentage}% used), leaving ${formatINR(
        rb.remainingBudget
      )} (safe pace: ${formatINR(budgetAdvice.safeDailyAllowancePaise)}/day across ${
        budgetAdvice.remainingDays
      } remaining day(s)).`;
    }

    return {
      answer,
      supportingData: {
        type: 'budget_status',
        month: rb.month,
        metrics: [
          { label: 'Monthly Budget', value: rb.hasBudgetConfigured ? formatINR(rb.totalBudget) : 'Not set' },
          { label: 'Spent', value: formatINR(rb.totalExpenses) },
          {
            label: rb.isBudgetExceeded ? 'Exceeded By' : 'Remaining',
            value: rb.isBudgetExceeded
              ? formatINR(rb.exceededAmount)
              : formatINR(rb.remainingBudget),
          },
          { label: 'Usage %', value: `${rb.budgetUsagePercentage}%` },
        ],
      },
      groundedFacts: { remainingBudget: rb, budgetAdvice },
    };
  }

  // 4. Compare months / why expenses are increasing
  if (/compare|last month|previous month|why.*increas|increas|rising|went up/.test(q)) {
    const comp = analysis.monthComparison;
    const activeExp = analysis.totals.monthlyExpensesPaise;
    const prevExp = activeExp - comp.expenseDeltaPaise;
    const activeInc = analysis.totals.monthlyIncomePaise;
    const prevInc = activeInc - comp.incomeDeltaPaise;

    if (!comp.hasPreviousData && activeExp === 0 && activeInc === 0) {
      return {
        answer: `No transactions are recorded in ${comp.activeMonth} or ${comp.previousMonth} yet, so a comparison cannot be calculated.`,
        supportingData: { type: 'comparison', month: comp.activeMonth, metrics: [] },
        groundedFacts: { monthComparison: comp },
      };
    }

    const driverText =
      analysis.categoryIncreases.length > 0
        ? ` Key category driver(s): ${analysis.categoryIncreases
            .slice(0, 3)
            .map((c) => `${c.categoryName} (+${formatINR(c.deltaPaise)}, +${c.pctIncrease}%)`)
            .join('; ')}.`
        : '';

    const answer = `Comparing ${comp.activeMonth} against ${comp.previousMonth}: Income changed from ${formatINR(
      prevInc
    )} to ${formatINR(activeInc)} (${comp.incomeDeltaPaise >= 0 ? '+' : ''}${formatINR(
      comp.incomeDeltaPaise
    )}), and expenses changed from ${formatINR(prevExp)} to ${formatINR(activeExp)} (${
      comp.expenseDeltaPaise >= 0 ? '+' : ''
    }${formatINR(comp.expenseDeltaPaise)}). Net savings change: ${
      comp.savingsDeltaPaise >= 0 ? '+' : ''
    }${formatINR(comp.savingsDeltaPaise)}.${driverText}`;

    return {
      answer,
      supportingData: {
        type: 'comparison',
        month: comp.activeMonth,
        metrics: [
          { label: `${comp.activeMonth} Expenses`, value: formatINR(activeExp) },
          { label: `${comp.previousMonth} Expenses`, value: formatINR(prevExp) },
          {
            label: 'Expense Delta',
            value: `${comp.expenseDeltaPaise >= 0 ? '+' : ''}${formatINR(comp.expenseDeltaPaise)}`,
          },
          {
            label: 'Savings Delta',
            value: `${comp.savingsDeltaPaise >= 0 ? '+' : ''}${formatINR(comp.savingsDeltaPaise)}`,
          },
        ],
      },
      groundedFacts: {
        monthComparison: comp,
        categoryIncreases: analysis.categoryIncreases,
      },
    };
  }

  // 5. Savings goals guidance
  if (/goal|target|achieve/.test(q)) {
    const goals = analysis.goalIntelligence;
    if (goals.length === 0) {
      return {
        answer:
          'You have not created any savings goals yet. Add a goal in Savings Goals (such as Emergency fund, Laptop, or Education) to get contribution timelines.',
        supportingData: { type: 'goals', metrics: [] },
        groundedFacts: { goals: [] },
      };
    }

    const lines = goals.slice(0, 4).map(
      (g) =>
        `${g.name}: ${formatINR(g.currentAmountPaise)} / ${formatINR(
          g.targetAmountPaise
        )} (${g.progressPct}%). ${g.advice}`
    );

    return {
      answer: `Here is your savings goal progress based on current allocations and monthly surplus: ${lines.join(
        ' '
      )}`,
      supportingData: {
        type: 'goals',
        metrics: goals.slice(0, 4).map((g) => ({
          label: g.name,
          value: `${g.progressPct}% (${formatINR(g.remainingAmountPaise)} left)`,
        })),
      },
      groundedFacts: { goalIntelligence: goals },
    };
  }

  // 6. Which category to reduce / cut
  if (/reduce|cut|save more|unnecessary/.test(q)) {
    const reducible = analysis.reducibleCategories;
    const topCats = analysis.categoryBreakdown;

    if (reducible.length > 0) {
      const top = reducible[0];
      const trim15 = Math.round(top.totalPaise * 0.15);
      return {
        answer: `In ${targetMonth}, ${top.categoryName} is your highest discretionary spending category at ${formatINR(
          top.totalPaise
        )} (${top.percentage}% of expenses). Trimming ${top.categoryName} by 15% would save approximately ${formatINR(
          trim15
        )} this cycle.`,
        supportingData: {
          type: 'reducible',
          month: targetMonth,
          metrics: [
            { label: `${top.categoryName} Spend`, value: formatINR(top.totalPaise) },
            { label: 'Share', value: `${top.percentage}%` },
            { label: 'Est. 15% Reduction', value: formatINR(trim15) },
          ],
        },
        groundedFacts: { reducibleCategories: reducible, topCategories: topCats.slice(0, 5) },
      };
    }

    if (topCats.length > 0) {
      const top = topCats[0];
      return {
        answer: `Your highest expense category in ${targetMonth} is ${top.categoryName} (${formatINR(
          top.totalPaise
        )}, ${top.percentage}%). Review line items in ${top.categoryName} on the Transactions page to see if any costs are negotiable or non-essential.`,
        supportingData: {
          type: 'reducible',
          month: targetMonth,
          metrics: [
            { label: top.categoryName, value: formatINR(top.totalPaise) },
            { label: 'Share', value: `${top.percentage}%` },
          ],
        },
        groundedFacts: { topCategories: topCats.slice(0, 5) },
      };
    }

    return {
      answer: `No expense records exist in ${targetMonth} to identify reducible categories.`,
      supportingData: { type: 'reducible', month: targetMonth, metrics: [] },
      groundedFacts: {},
    };
  }

  // 7. How much can I save this month?
  if (/how much.*save|can i save|savings/.test(q)) {
    const income = analysis.totals.monthlyIncomePaise;
    const expenses = analysis.totals.monthlyExpensesPaise;
    const net = analysis.totals.monthlyNetSavingsPaise;
    const rate =
      income > 0 ? Number((((income - expenses) / income) * 100).toFixed(1)) : 0;

    const answer =
      income === 0 && expenses === 0
        ? `No income or expenses are recorded in ${targetMonth} yet.`
        : net >= 0
        ? `In ${targetMonth}, your income is ${formatINR(income)} and expenses are ${formatINR(
            expenses
          )}, giving a current net savings capacity of ${formatINR(
            net
          )} (${rate}% savings rate).`
        : `In ${targetMonth}, expenses (${formatINR(expenses)}) exceed income (${formatINR(
            income
          )}) by ${formatINR(
            Math.abs(net)
          )}, so there is currently a deficit rather than positive monthly savings.`;

    return {
      answer,
      supportingData: {
        type: 'savings_capacity',
        month: targetMonth,
        metrics: [
          { label: 'Month Income', value: formatINR(income) },
          { label: 'Month Expenses', value: formatINR(expenses) },
          { label: 'Net Savings', value: formatINR(net) },
          { label: 'Savings Rate', value: `${rate}%` },
        ],
      },
      groundedFacts: { month: targetMonth, income, expenses, net, rate },
    };
  }

  // 8. Top spending / default financial overview ("Where am I spending the most money?")
  const topCategories = analysis.categoryBreakdown;
  if (topCategories.length === 0) {
    return {
      answer: `No expense transactions are recorded in ${targetMonth}. Add transactions to see where your money is going.`,
      supportingData: { type: 'top_spending', month: targetMonth, metrics: [] },
      groundedFacts: { month: targetMonth, totals: analysis.totals },
    };
  }

  const top3 = topCategories.slice(0, 3);
  const summaryLines = top3
    .map((c, idx) => `${idx + 1}. ${c.categoryName}: ${formatINR(c.totalPaise)} (${c.percentage}%)`)
    .join(' | ');

  return {
    answer: `In ${targetMonth}, your top spending categories out of ${formatINR(
      analysis.totals.periodExpensesPaise
    )} total expenses are: ${summaryLines}.`,
    supportingData: {
      type: 'top_spending',
      month: targetMonth,
      metrics: top3.map((c) => ({
        label: c.categoryName,
        value: `${formatINR(c.totalPaise)} (${c.percentage}%)`,
      })),
    },
    groundedFacts: {
      month: targetMonth,
      totalExpenses: formatINR(analysis.totals.periodExpensesPaise),
      topCategories: top3,
    },
  };
}

export function getUserChatSessions(userId) {
  return listChatSessions(userId);
}

export function getChatSessionHistory(sessionId, userId) {
  const session = findChatSessionById(sessionId, userId);
  if (!session) {
    throw new AppError('Chat session not found.', 404, 'CHAT_SESSION_NOT_FOUND');
  }
  const messages = listChatMessages(sessionId, userId);
  return { session, messages };
}

export function removeChatSession(sessionId, userId) {
  const deleted = deleteChatSession(sessionId, userId);
  if (!deleted) {
    throw new AppError('Chat session not found.', 404, 'CHAT_SESSION_NOT_FOUND');
  }
  return { deleted: true, id: sessionId };
}

export async function processFinancialChatTurn(userId, { sessionId = null, message }) {
  let session;
  if (sessionId) {
    session = findChatSessionById(sessionId, userId);
    if (!session) {
      throw new AppError('Chat session not found.', 404, 'CHAT_SESSION_NOT_FOUND');
    }
  } else {
    const title = message.trim().slice(0, 48);
    session = createChatSession(userId, title || 'Financial Assistant');
  }

  const priorHistory = listChatMessages(session.id, userId, 20);
  const userMsg = addChatMessage({
    sessionId: session.id,
    userId,
    role: 'user',
    content: message,
  });

  const toolResults = runPredefinedFinancialTools(userId, message, priorHistory);
  const { answer, supportingData, groundedFacts } = buildGroundedResponsePayload(
    message,
    toolResults
  );

  const llmResult = await generateLlmChatAnswer({
    question: message,
    conversationHistory: priorHistory,
    groundedFacts,
    deterministicAnswer: answer,
  });

  const assistantMsg = addChatMessage({
    sessionId: session.id,
    userId,
    role: 'assistant',
    content: llmResult.answer,
    supportingData,
    providerMode: llmResult.providerMode,
  });

  return {
    session,
    userMessage: userMsg,
    assistantMessage: assistantMsg,
    providerMode: llmResult.providerMode,
    model: llmResult.model,
    fallbackUsed: llmResult.fallbackUsed,
  };
}
