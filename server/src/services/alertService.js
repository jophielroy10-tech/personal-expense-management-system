import {
  dismissNotification,
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
  upsertSmartNotifications,
} from '../repositories/aiRepository.js';
import { formatINR } from '../utils/currencyUtils.js';

export function syncAndGetSmartAlerts(userId, analysis, predictions, budgetAdvice) {
  const month = analysis.scope.activeMonth;
  const candidateAlerts = [];

  // 1. Budget exceeded & approaching limits
  for (const budget of analysis.budgetUtilisation || []) {
    if (budget.alertLevel === 'exceeded') {
      candidateAlerts.push({
        dedupeKey: `budget-exceeded-${month}-${budget.id}`,
        type: 'budget_exceeded',
        severity: 'critical',
        title: `${budget.categoryName} Budget Exceeded`,
        message: `Spent ${formatINR(budget.spentPaise)} against a ${formatINR(
          budget.limitPaise
        )} limit in ${month} (${budget.percentageUsed}%).`,
        metadata: { budgetId: budget.id, categoryName: budget.categoryName, month },
      });
    } else if (
      budget.alertLevel === 'reached' ||
      budget.alertLevel === 'critical' ||
      budget.alertLevel === 'warning'
    ) {
      candidateAlerts.push({
        dedupeKey: `budget-approaching-${month}-${budget.id}`,
        type: 'budget_approaching',
        severity: budget.alertLevel === 'warning' ? 'warning' : 'critical',
        title: `${budget.categoryName} Budget at ${budget.percentageUsed}%`,
        message: `Remaining capacity is ${formatINR(Math.max(0, budget.remainingPaise))} out of ${formatINR(
          budget.limitPaise
        )} for ${month}.`,
        metadata: { budgetId: budget.id, categoryName: budget.categoryName, month },
      });
    }
  }

  // 2. Unusual category spending increases
  for (const inc of (analysis.categoryIncreases || []).slice(0, 3)) {
    candidateAlerts.push({
      dedupeKey: `unusual-spending-${month}-${inc.categoryId}`,
      type: 'unusual_spending',
      severity: inc.pctIncrease >= 50 ? 'warning' : 'info',
      title: `Unusual ${inc.categoryName} Increase (+${inc.pctIncrease}%)`,
      message: `${inc.categoryName} increased by ${formatINR(
        inc.deltaPaise
      )} compared to ${analysis.scope.previousMonth}.`,
      metadata: { categoryId: inc.categoryId, month },
    });
  }

  // 3. Rapid overall monthly expense increase (> 25% over previous month with >= ₹1,000 jump)
  const prevExpenses =
    analysis.totals.monthlyExpensesPaise - (analysis.monthComparison?.expenseDeltaPaise || 0);
  if (
    analysis.monthComparison?.hasPreviousData &&
    prevExpenses > 0 &&
    analysis.monthComparison.expenseDeltaPaise >= 100000
  ) {
    const pctJump = Number(
      ((analysis.monthComparison.expenseDeltaPaise / prevExpenses) * 100).toFixed(1)
    );
    if (pctJump >= 25) {
      candidateAlerts.push({
        dedupeKey: `rapid-expense-increase-${month}`,
        type: 'rapid_expense_increase',
        severity: 'warning',
        title: `Rapid Expense Increase (+${pctJump}%)`,
        message: `Total spending in ${month} (${formatINR(
          analysis.totals.monthlyExpensesPaise
        )}) is ${formatINR(analysis.monthComparison.expenseDeltaPaise)} higher than ${
          analysis.scope.previousMonth
        }.`,
        metadata: { month, pctJump },
      });
    }
  }

  // 4. High burn rate on budgets
  for (const evalItem of budgetAdvice?.evaluations || []) {
    if (evalItem.status === 'high_burn_rate') {
      candidateAlerts.push({
        dedupeKey: `high-burn-${month}-${evalItem.budgetId}`,
        type: 'high_burn_rate',
        severity: 'warning',
        title: `Fast Spending Pace on ${evalItem.categoryName}`,
        message: evalItem.recommendationText,
        metadata: { budgetId: evalItem.budgetId, month },
      });
    }
  }

  // 5. Savings goals falling behind
  for (const goal of analysis.goalIntelligence || []) {
    if (goal.isFallingBehind && goal.status !== 'completed') {
      candidateAlerts.push({
        dedupeKey: `goal-behind-${goal.id}-${month}`,
        type: 'goal_behind',
        severity: 'warning',
        title: `Goal Falling Behind: ${goal.name}`,
        message: goal.advice,
        metadata: { goalId: goal.id, month },
      });
    }
  }

  // 6. Month-end forecast alert (when estimate exceeds budget or income)
  if (predictions?.endOfMonthForecast?.hasSufficientData) {
    const eom = predictions.endOfMonthForecast;
    const budgetLimit = analysis.remainingBudget?.totalBudget || 0;
    const monthIncome = analysis.totals.monthlyIncomePaise || 0;

    if (budgetLimit > 0 && eom.predictedTotalPaise > budgetLimit) {
      candidateAlerts.push({
        dedupeKey: `month-end-forecast-budget-${month}`,
        type: 'month_end_forecast',
        severity: 'warning',
        title: 'Month-End Forecast Exceeds Budget (Estimate)',
        message: `At your current pace, estimated ${month} spending is ${formatINR(
          eom.predictedTotalPaise
        )} vs your ${formatINR(budgetLimit)} budget.`,
        metadata: { month, isEstimate: true },
      });
    } else if (monthIncome > 0 && eom.predictedTotalPaise > monthIncome) {
      candidateAlerts.push({
        dedupeKey: `month-end-forecast-income-${month}`,
        type: 'month_end_forecast',
        severity: 'critical',
        title: 'Month-End Forecast Exceeds Income (Estimate)',
        message: `Projected ${month} spending (${formatINR(
          eom.predictedTotalPaise
        )}) is pacing above recorded income (${formatINR(monthIncome)}).`,
        metadata: { month, isEstimate: true },
      });
    }
  }

  // 7. Potential savings opportunity (reducible category or repeated small spend)
  if ((analysis.reducibleCategories || []).length > 0) {
    const topDisc = analysis.reducibleCategories[0];
    if (topDisc.suggestedTrim10PctPaise >= 20000) {
      candidateAlerts.push({
        dedupeKey: `savings-opportunity-${month}-${topDisc.categoryId}`,
        type: 'savings_opportunity',
        severity: 'info',
        title: `Savings Opportunity in ${topDisc.categoryName}`,
        message: `A 10% reduction in ${topDisc.categoryName} could retain an estimated ${formatINR(
          topDisc.suggestedTrim10PctPaise
        )} based on ${month} records.`,
        metadata: { categoryId: topDisc.categoryId, month },
      });
    }
  }

  upsertSmartNotifications(userId, candidateAlerts);
  const alerts = listNotificationsForUser(userId, false);
  const unreadCount = alerts.filter((a) => !a.isRead).length;

  return {
    unreadCount,
    alerts,
  };
}

export function getAlertsList(userId) {
  const alerts = listNotificationsForUser(userId, false);
  return {
    unreadCount: alerts.filter((a) => !a.isRead).length,
    alerts,
  };
}

export function setAlertRead(id, userId) {
  return markNotificationRead(id, userId);
}

export function setAlertDismissed(id, userId) {
  return dismissNotification(id, userId);
}

export function setAllAlertsRead(userId) {
  markAllNotificationsRead(userId);
}
