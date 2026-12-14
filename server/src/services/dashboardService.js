import { getMonthlyBudgetLimit } from '../repositories/budgetRepository.js';
import { listSavingsGoalsByUser } from '../repositories/goalRepository.js';
import {
  getExpenseBreakdownByCategory,
  getMonthlyAggregates,
  getRecentTransactions,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import {
  calculateExpenseRate,
  calculateNetSavings,
  calculateRemainingBudgetMetrics,
  calculateSavingsRate,
} from '../utils/calculations.js';
import { paiseToRupees } from '../utils/currencyUtils.js';
import {
  getCurrentYearMonth,
  getMonthBounds,
  getRecentMonthsList,
  resolveDateRange,
} from '../utils/dateUtils.js';

function resolveTargetBudgetMonth(explicitMonth, preset, dateRange, now) {
  if (explicitMonth) {
    return explicitMonth;
  }
  if (preset === 'previous_month' && dateRange.startDate) {
    return dateRange.startDate.slice(0, 7);
  }
  if (preset === 'custom' && dateRange.endDate) {
    return dateRange.endDate.slice(0, 7);
  }
  return getCurrentYearMonth(now);
}

export function getDashboardSummary({
  userId,
  preset = 'this_month',
  startDate = null,
  endDate = null,
  month = null,
}) {
  const now = new Date();
  const dateRange = resolveDateRange(preset, startDate, endDate, now);

  const periodTotals = getSummaryTotals({
    userId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  });

  const totalIncomePaise = periodTotals.totalIncomePaise;
  const totalExpensesPaise = periodTotals.totalExpensesPaise;
  const netSavingsPaise = calculateNetSavings(totalIncomePaise, totalExpensesPaise);
  const savingsRate = calculateSavingsRate(totalIncomePaise, totalExpensesPaise);
  const expenseRate = calculateExpenseRate(totalIncomePaise, totalExpensesPaise);

  const selectedBudgetMonth = resolveTargetBudgetMonth(month, preset, dateRange, now);
  const [budgetYear, budgetMonthNum] = selectedBudgetMonth.split('-').map(Number);
  const budgetMonthBounds = getMonthBounds(budgetYear, budgetMonthNum - 1);
  const budgetMonthTotals = getSummaryTotals({
    userId,
    startDate: budgetMonthBounds.startDate,
    endDate: budgetMonthBounds.endDate,
  });

  const monthlyBudgetLimitPaise = getMonthlyBudgetLimit(userId, selectedBudgetMonth);
  const budgetMetrics = calculateRemainingBudgetMetrics(
    monthlyBudgetLimitPaise,
    budgetMonthTotals.totalExpensesPaise
  );

  const recentMonths = getRecentMonthsList(6, now);
  const startMonth = recentMonths[0]?.month || getCurrentYearMonth(now);
  const rawMonthlyRows = getMonthlyAggregates({ userId, startMonth });
  const monthlyMap = new Map(rawMonthlyRows.map((row) => [row.month, row]));

  let runningCumulativePaise = 0;
  const monthlySeries = recentMonths.map(({ month: mKey, label }) => {
    const row = monthlyMap.get(mKey);
    const incomePaise = row?.incomePaise || 0;
    const expensesPaise = row?.expensesPaise || 0;
    const monthNetPaise = calculateNetSavings(incomePaise, expensesPaise);
    runningCumulativePaise += monthNetPaise;

    return {
      month: mKey,
      label,
      incomePaise,
      expensesPaise,
      netSavingsPaise: monthNetPaise,
      cumulativeSavingsPaise: runningCumulativePaise,
      income: paiseToRupees(incomePaise),
      expenses: paiseToRupees(expensesPaise),
      netSavings: paiseToRupees(monthNetPaise),
      cumulativeSavings: paiseToRupees(runningCumulativePaise),
    };
  });

  const rawCategoryBreakdown = getExpenseBreakdownByCategory({
    userId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  });

  const expenseBreakdown = rawCategoryBreakdown.map((item) => ({
    ...item,
    amount: paiseToRupees(item.totalPaise),
    percentage:
      totalExpensesPaise > 0
        ? Number(((item.totalPaise / totalExpensesPaise) * 100).toFixed(1))
        : 0,
  }));

  const topExpenseCategories = expenseBreakdown.slice(0, 5);
  const recentTransactions = getRecentTransactions(userId, 6);
  const savingsGoals = listSavingsGoalsByUser(userId);

  return {
    currency: 'INR',
    dateRange,
    remainingBudget: {
      month: selectedBudgetMonth,
      ...budgetMetrics,
    },
    summary: {
      totalIncomePaise,
      totalExpensesPaise,
      netSavingsPaise,
      savingsRate,
      expenseRate,
      transactionCount: periodTotals.transactionCount,
      monthlyExpensesPaise: budgetMetrics.totalExpenses,
      monthlyIncomePaise: budgetMonthTotals.totalIncomePaise,
      monthlyNetSavingsPaise: calculateNetSavings(
        budgetMonthTotals.totalIncomePaise,
        budgetMetrics.totalExpenses
      ),
      monthlyBudgetLimitPaise: budgetMetrics.totalBudget,
      remainingBudgetPaise: budgetMetrics.remainingBudget,
      budgetUsagePercentage: budgetMetrics.budgetUsagePercentage,
      isBudgetExceeded: budgetMetrics.isBudgetExceeded,
      exceededAmountPaise: budgetMetrics.exceededAmount,
      hasBudgetConfigured: budgetMetrics.hasBudgetConfigured,
      currentMonth: selectedBudgetMonth,
    },
    currentMonthOverview: {
      month: selectedBudgetMonth,
      incomePaise: budgetMonthTotals.totalIncomePaise,
      expensesPaise: budgetMetrics.totalExpenses,
      netSavingsPaise: calculateNetSavings(
        budgetMonthTotals.totalIncomePaise,
        budgetMetrics.totalExpenses
      ),
      savingsRate: calculateSavingsRate(
        budgetMonthTotals.totalIncomePaise,
        budgetMetrics.totalExpenses
      ),
      expenseRate: calculateExpenseRate(
        budgetMonthTotals.totalIncomePaise,
        budgetMetrics.totalExpenses
      ),
      budgetLimitPaise: budgetMetrics.totalBudget,
      remainingBudgetPaise: budgetMetrics.remainingBudget,
      budgetUsagePercentage: budgetMetrics.budgetUsagePercentage,
      isBudgetExceeded: budgetMetrics.isBudgetExceeded,
      exceededAmountPaise: budgetMetrics.exceededAmount,
      hasBudgetConfigured: budgetMetrics.hasBudgetConfigured,
    },
    charts: {
      monthlySeries,
      expenseByCategory: expenseBreakdown,
    },
    topExpenseCategories,
    recentTransactions,
    savingsGoals,
  };
}
