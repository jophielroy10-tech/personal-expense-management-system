import { listBudgets } from './budgetService.js';
import {
  getCategoryMonthlyHistory,
  getDailyExpenseTotals,
  getMonthlyAggregatesInRange,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import { getCurrentYearMonth, getMonthBounds } from '../utils/dateUtils.js';

const PREDICTION_DISCLAIMER =
  'Estimate only — statistical projection from your historical SQLite records, not a guaranteed outcome.';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function computeLinearForecast(values) {
  const n = values.length;
  if (n === 0) return 0;
  if (n === 1) return Math.max(0, Math.round(values[0]));

  // Weighted moving average blended with linear trend slope (clamped for stability)
  let weightSum = 0;
  let weightedTotal = 0;
  for (let i = 0; i < n; i += 1) {
    const weight = i + 1;
    weightedTotal += values[i] * weight;
    weightSum += weight;
  }
  const wma = weightedTotal / weightSum;

  const xMean = (n - 1) / 2;
  const yMean = values.reduce((a, b) => a + b, 0) / n;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i += 1) {
    numerator += (i - xMean) * (values[i] - yMean);
    denominator += (i - xMean) ** 2;
  }
  const slope = denominator > 0 ? numerator / denominator : 0;
  const trendNext = yMean + slope * (n - xMean);
  const blended = Math.round(wma * 0.65 + trendNext * 0.35);

  return Math.max(0, blended);
}

export function generateExpensePredictions(userId, targetMonth = null) {
  const now = new Date();
  const activeMonth = targetMonth || getCurrentYearMonth(now);
  const [actY, actM] = activeMonth.split('-').map(Number);
  const activeBounds = getMonthBounds(actY, actM - 1);
  const daysInActiveMonth = new Date(actY, actM, 0).getDate();
  const isCurrentCalendarMonth = activeMonth === getCurrentYearMonth(now);
  const elapsedDays = isCurrentCalendarMonth ? Math.max(1, now.getDate()) : daysInActiveMonth;
  const remainingDays = isCurrentCalendarMonth ? Math.max(0, daysInActiveMonth - now.getDate()) : 0;

  const activeTotals = getSummaryTotals({
    userId,
    startDate: activeBounds.startDate,
    endDate: activeBounds.endDate,
  });
  const activeDailyRows = getDailyExpenseTotals({
    userId,
    startDate: activeBounds.startDate,
    endDate: activeBounds.endDate,
  });
  const activeExpenseTxCount = activeDailyRows.reduce((sum, r) => sum + r.count, 0);

  // Pull up to last 6 months ending at activeMonth
  const sixMonthsAgo = new Date(actY, actM - 6, 1);
  const sixMonthsStartKey = `${sixMonthsAgo.getFullYear()}-${pad2(sixMonthsAgo.getMonth() + 1)}`;
  const sixMonthsStartDate = `${sixMonthsStartKey}-01`;

  const monthlyRows = getMonthlyAggregatesInRange({
    userId,
    startDate: sixMonthsStartDate,
    endDate: activeBounds.endDate,
  });

  const priorCompletedMonths = monthlyRows.filter(
    (r) => r.month < activeMonth && (r.expensesPaise > 0 || r.incomePaise > 0)
  );
  const monthsWithExpenses = monthlyRows.filter((r) => r.expensesPaise > 0);

  // 1. End-of-month prediction
  const hasSufficientEndOfMonthData =
    activeExpenseTxCount >= 2 || (activeTotals.totalExpensesPaise > 0 && priorCompletedMonths.length >= 1);

  let endOfMonthForecast = {
    hasSufficientData: false,
    isEstimate: true,
    month: activeMonth,
    spentSoFarPaise: activeTotals.totalExpensesPaise,
    predictedTotalPaise: null,
    lowEstimatePaise: null,
    highEstimatePaise: null,
    projectedRemainingSpendPaise: null,
    dailyRunRatePaise: null,
    elapsedDays,
    daysInMonth: daysInActiveMonth,
    remainingDays,
    reason:
      'At least 2 expense transactions in the selected month (or prior monthly history) are required before estimating month-end spending.',
  };

  if (hasSufficientEndOfMonthData) {
    const dailyRunRate = activeTotals.totalExpensesPaise / elapsedDays;
    const runRateProjection = Math.round(dailyRunRate * daysInActiveMonth);

    let blendedProjection = runRateProjection;
    if (priorCompletedMonths.length > 0) {
      const priorAvg =
        priorCompletedMonths.reduce((s, r) => s + r.expensesPaise, 0) /
        priorCompletedMonths.length;
      const elapsedRatio = elapsedDays / daysInActiveMonth;
      // Early in the month, anchor more to historical average; later in month, anchor more to actual run rate
      const runRateWeight = Math.min(0.85, Math.max(0.35, elapsedRatio));
      blendedProjection = Math.round(
        runRateProjection * runRateWeight + priorAvg * (1 - runRateWeight)
      );
    }

    const predictedTotal = Math.max(activeTotals.totalExpensesPaise, blendedProjection);
    const spread = Math.round(predictedTotal * 0.12);

    endOfMonthForecast = {
      hasSufficientData: true,
      isEstimate: true,
      month: activeMonth,
      spentSoFarPaise: activeTotals.totalExpensesPaise,
      predictedTotalPaise: predictedTotal,
      lowEstimatePaise: Math.max(activeTotals.totalExpensesPaise, predictedTotal - spread),
      highEstimatePaise: predictedTotal + spread,
      projectedRemainingSpendPaise: Math.max(0, predictedTotal - activeTotals.totalExpensesPaise),
      dailyRunRatePaise: Math.round(dailyRunRate),
      elapsedDays,
      daysInMonth: daysInActiveMonth,
      remainingDays,
      reason: `Projected from ${activeExpenseTxCount} expense entries over ${elapsedDays} elapsed day(s)${
        priorCompletedMonths.length > 0
          ? ` blended with ${priorCompletedMonths.length} prior month(s).`
          : '.'
      }`,
    };
  }

  // 2. Next-month prediction (requires >= 2 distinct months with expense history)
  const nextMonthDate = new Date(actY, actM, 1);
  const nextMonthKey = `${nextMonthDate.getFullYear()}-${pad2(nextMonthDate.getMonth() + 1)}`;
  const hasSufficientNextMonthData = monthsWithExpenses.length >= 2;

  let nextMonthForecast = {
    hasSufficientData: false,
    isEstimate: true,
    month: nextMonthKey,
    predictedExpensesPaise: null,
    estimatedIncomePaise: null,
    estimatedPotentialSavingsPaise: null,
    monthsAnalyzed: monthsWithExpenses.length,
    reason:
      'At least 2 distinct months of expense records are required to estimate next month expenses.',
  };

  if (hasSufficientNextMonthData) {
    const expenseSeries = monthsWithExpenses.map((m) => m.expensesPaise);
    const predictedExpensesPaise = computeLinearForecast(expenseSeries);

    const incomeSeries = monthlyRows
      .filter((m) => m.incomePaise > 0)
      .map((m) => m.incomePaise);
    const estimatedIncomePaise =
      incomeSeries.length > 0
        ? Math.round(incomeSeries.reduce((s, v) => s + v, 0) / incomeSeries.length)
        : 0;

    const estimatedPotentialSavingsPaise =
      estimatedIncomePaise > 0 ? estimatedIncomePaise - predictedExpensesPaise : null;

    nextMonthForecast = {
      hasSufficientData: true,
      isEstimate: true,
      month: nextMonthKey,
      predictedExpensesPaise,
      estimatedIncomePaise,
      estimatedPotentialSavingsPaise,
      monthsAnalyzed: monthsWithExpenses.length,
      reason: `Weighted moving average & trend across ${monthsWithExpenses.length} recorded month(s).`,
    };
  }

  // 3. Category-wise spending predictions & likely budget overruns
  const categoryHistoryRows = getCategoryMonthlyHistory({
    userId,
    startMonth: sixMonthsStartKey,
  });

  const activeBudgets = listBudgets(userId, activeMonth).budgets;
  const budgetByCategory = new Map(
    activeBudgets.filter((b) => b.categoryId !== null).map((b) => [b.categoryId, b])
  );

  const byCategoryMap = new Map();
  for (const row of categoryHistoryRows) {
    if (!byCategoryMap.has(row.categoryId)) {
      byCategoryMap.set(row.categoryId, {
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        color: row.color,
        months: new Map(),
      });
    }
    byCategoryMap.get(row.categoryId).months.set(row.month, row.totalPaise);
  }

  const categoryPredictions = [];
  for (const entry of byCategoryMap.values()) {
    const currentSpentPaise = entry.months.get(activeMonth) || 0;
    const historicalValues = Array.from(entry.months.entries())
      .filter(([m]) => m <= activeMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);

    if (historicalValues.length < 2 && currentSpentPaise === 0) {
      continue;
    }

    const predictedNextMonthPaise =
      historicalValues.length >= 2
        ? computeLinearForecast(historicalValues)
        : currentSpentPaise;

    const runRateMonthEnd =
      isCurrentCalendarMonth && currentSpentPaise > 0
        ? Math.max(
            currentSpentPaise,
            Math.round((currentSpentPaise / elapsedDays) * daysInActiveMonth)
          )
        : currentSpentPaise;

    const budget = budgetByCategory.get(entry.categoryId);
    const budgetLimitPaise = budget?.limitPaise || 0;
    const likelyToExceedBudget =
      budgetLimitPaise > 0 && runRateMonthEnd > budgetLimitPaise;
    const projectedOveragePaise = likelyToExceedBudget
      ? runRateMonthEnd - budgetLimitPaise
      : 0;
    const projectedUsagePct =
      budgetLimitPaise > 0
        ? Number(((runRateMonthEnd / budgetLimitPaise) * 100).toFixed(1))
        : null;

    categoryPredictions.push({
      categoryId: entry.categoryId,
      categoryName: entry.categoryName,
      color: entry.color,
      currentSpentPaise,
      predictedEndOfMonthPaise: runRateMonthEnd,
      predictedNextMonthPaise,
      monthsWithData: historicalValues.length,
      budgetLimitPaise,
      projectedUsagePct,
      likelyToExceedBudget,
      projectedOveragePaise,
      isEstimate: true,
    });
  }

  categoryPredictions.sort((a, b) => b.predictedNextMonthPaise - a.predictedNextMonthPaise);

  const categoriesLikelyToExceed = categoryPredictions.filter((c) => c.likelyToExceedBudget);

  // Chart series combining actual monthly expenses + next month projected point
  const forecastChartSeries = monthlyRows.map((row) => ({
    label: row.month,
    actualExpenses: Number((row.expensesPaise / 100).toFixed(2)),
    projectedExpenses: null,
    isEstimate: false,
  }));

  if (nextMonthForecast.hasSufficientData) {
    forecastChartSeries.push({
      label: `${nextMonthKey} (Est.)`,
      actualExpenses: null,
      projectedExpenses: Number((nextMonthForecast.predictedExpensesPaise / 100).toFixed(2)),
      isEstimate: true,
    });
  }

  return {
    disclaimer: PREDICTION_DISCLAIMER,
    isEstimate: true,
    activeMonth,
    endOfMonthForecast,
    nextMonthForecast,
    categoryPredictions,
    categoriesLikelyToExceed,
    forecastChartSeries,
  };
}
