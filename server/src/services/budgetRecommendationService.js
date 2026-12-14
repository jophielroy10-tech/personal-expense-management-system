import { AppError } from '../middleware/errorMiddleware.js';
import { listBudgets, addMonthlyBudget, editMonthlyBudget } from './budgetService.js';
import {
  findBudgetByMonthAndCategory,
} from '../repositories/budgetRepository.js';
import {
  findCategoryByIdForUser,
  listCategoriesByUser,
} from '../repositories/categoryRepository.js';
import {
  getCategoryMonthlyHistory,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import { formatINR } from '../utils/currencyUtils.js';
import { getCurrentYearMonth, getMonthBounds } from '../utils/dateUtils.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function roundToCleanRupeesPaise(paise) {
  const rupees = paise / 100;
  if (rupees <= 500) return Math.ceil(rupees / 50) * 50 * 100;
  if (rupees <= 5000) return Math.ceil(rupees / 100) * 100 * 100;
  return Math.ceil(rupees / 500) * 500 * 100;
}

export function generateBudgetRecommendations(userId, targetMonth = null) {
  const now = new Date();
  const activeMonth = targetMonth || getCurrentYearMonth(now);
  const [actY, actM] = activeMonth.split('-').map(Number);
  const bounds = getMonthBounds(actY, actM - 1);
  const daysInMonth = new Date(actY, actM, 0).getDate();
  const isCurrentMonth = activeMonth === getCurrentYearMonth(now);
  const elapsedDays = isCurrentMonth ? Math.max(1, now.getDate()) : daysInMonth;
  const remainingDays = isCurrentMonth ? Math.max(1, daysInMonth - now.getDate() + 1) : daysInMonth;
  const expectedPacePct = Number(((elapsedDays / daysInMonth) * 100).toFixed(1));

  const monthTotals = getSummaryTotals({
    userId,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
  });

  const budgetOverview = listBudgets(userId, activeMonth);
  const budgets = budgetOverview.budgets;
  const expenseCategories = listCategoriesByUser(userId, 'expense');

  // Trailing 3 months historical category averages
  const threeMonthsAgo = new Date(actY, actM - 4, 1);
  const historyStartMonth = `${threeMonthsAgo.getFullYear()}-${pad2(
    threeMonthsAgo.getMonth() + 1
  )}`;
  const catHistoryRows = getCategoryMonthlyHistory({
    userId,
    startMonth: historyStartMonth,
  }).filter((r) => r.month < activeMonth);

  const catHistoryMap = new Map();
  for (const row of catHistoryRows) {
    if (!catHistoryMap.has(row.categoryId)) {
      catHistoryMap.set(row.categoryId, []);
    }
    catHistoryMap.get(row.categoryId).push(row.totalPaise);
  }

  const avgByCategory = new Map();
  for (const [catId, totals] of catHistoryMap.entries()) {
    const avg = Math.round(totals.reduce((s, v) => s + v, 0) / totals.length);
    avgByCategory.set(catId, { avgPaise: avg, monthsCount: totals.length });
  }

  const evaluations = [];
  const recommendations = [];
  const budgetedCategoryIds = new Set();

  for (const budget of budgets) {
    if (budget.categoryId !== null) {
      budgetedCategoryIds.add(budget.categoryId);
    }

    const hist = budget.categoryId ? avgByCategory.get(budget.categoryId) : null;
    const isHighBurnRate =
      isCurrentMonth &&
      budget.limitPaise > 0 &&
      budget.percentageUsed > expectedPacePct + 20 &&
      budget.percentageUsed >= 50;

    const isUnrealistic =
      hist &&
      hist.monthsCount >= 2 &&
      budget.limitPaise > 0 &&
      budget.limitPaise < Math.round(hist.avgPaise * 0.65);

    let status = 'healthy';
    let recommendationText = 'Budget limit aligns with spending pace.';
    let recommendedLimitPaise = null;

    if (budget.alertLevel === 'exceeded') {
      status = 'overrun';
      const suggested = hist
        ? roundToCleanRupeesPaise(Math.max(budget.spentPaise, hist.avgPaise))
        : roundToCleanRupeesPaise(Math.round(budget.spentPaise * 1.1));
      recommendedLimitPaise = suggested;
      recommendationText = `Exceeded by ${formatINR(
        Math.abs(budget.remainingPaise)
      )}. Consider raising limit to ${formatINR(
        suggested
      )} or tightening discretionary spend next month.`;
    } else if (isUnrealistic) {
      status = 'unrealistic';
      recommendedLimitPaise = roundToCleanRupeesPaise(hist.avgPaise);
      recommendationText = `Limit (${formatINR(
        budget.limitPaise
      )}) is over 35% below your ${hist.monthsCount}-month average (${formatINR(
        hist.avgPaise
      )}). Consider adjusting to ${formatINR(recommendedLimitPaise)} for realism.`;
    } else if (isHighBurnRate) {
      status = 'high_burn_rate';
      recommendationText = `${budget.percentageUsed}% of budget consumed by day ${elapsedDays} of ${daysInMonth} (calendar pace: ${expectedPacePct}%). Slow daily spend to stay under limit.`;
    }

    evaluations.push({
      budgetId: budget.id,
      categoryId: budget.categoryId,
      categoryName: budget.categoryName,
      month: budget.month,
      limitPaise: budget.limitPaise,
      spentPaise: budget.spentPaise,
      remainingPaise: budget.remainingPaise,
      percentageUsed: budget.percentageUsed,
      expectedPacePct,
      historicalAvgPaise: hist?.avgPaise || null,
      status,
      isHighBurnRate,
      isUnrealistic,
      recommendationText,
      recommendedLimitPaise,
    });

    if (recommendedLimitPaise && recommendedLimitPaise !== budget.limitPaise) {
      recommendations.push({
        id: `adjust-budget-${budget.id}`,
        actionType: 'update',
        budgetId: budget.id,
        categoryId: budget.categoryId,
        categoryName: budget.categoryName,
        month: activeMonth,
        currentLimitPaise: budget.limitPaise,
        recommendedLimitPaise,
        reason: recommendationText,
        requiresUserApproval: true,
      });
    }
  }

  // Check if total category budgets exceed monthly income
  const totalCategoryBudgetPaise = budgets
    .filter((b) => b.categoryId !== null)
    .reduce((sum, b) => sum + b.limitPaise, 0);
  const budgetsExceedIncome =
    monthTotals.totalIncomePaise > 0 && totalCategoryBudgetPaise > monthTotals.totalIncomePaise;

  // Suggest category-wise limits for unbudgeted active categories with historical spend
  for (const cat of expenseCategories) {
    if (budgetedCategoryIds.has(cat.id)) continue;
    const hist = avgByCategory.get(cat.id);
    if (!hist || hist.avgPaise < 50000) continue;

    const suggestedLimitPaise = roundToCleanRupeesPaise(Math.round(hist.avgPaise * 1.05));
    recommendations.push({
      id: `create-budget-${cat.id}-${activeMonth}`,
      actionType: 'create',
      budgetId: null,
      categoryId: cat.id,
      categoryName: cat.name,
      month: activeMonth,
      currentLimitPaise: 0,
      recommendedLimitPaise: suggestedLimitPaise,
      reason: `You averaged ${formatINR(hist.avgPaise)}/month on ${cat.name} over ${
        hist.monthsCount
      } prior month(s) with no budget cap set.`,
      requiresUserApproval: true,
    });
  }

  const totalLimit = budgetOverview.summary.totalBudgetLimitPaise;
  const remainingCapacityPaise =
    totalLimit > 0 ? Math.max(0, totalLimit - monthTotals.totalExpensesPaise) : 0;
  const safeDailyAllowancePaise =
    totalLimit > 0 ? Math.floor(remainingCapacityPaise / remainingDays) : 0;

  return {
    month: activeMonth,
    requiresUserApproval: true,
    calendarPacePct: expectedPacePct,
    remainingDays,
    remainingSpendingCapacityPaise: remainingCapacityPaise,
    safeDailyAllowancePaise,
    budgetsExceedIncome,
    totalCategoryBudgetPaise,
    monthlyIncomePaise: monthTotals.totalIncomePaise,
    evaluations,
    recommendations: recommendations.slice(0, 8),
  };
}

export function applyApprovedBudgetRecommendation(
  userId,
  { categoryId = null, month, limitPaise, confirmed }
) {
  if (confirmed !== true) {
    throw new AppError(
      'Explicit user confirmation is required before applying a budget recommendation.',
      400,
      'CONFIRMATION_REQUIRED'
    );
  }

  if (categoryId !== null) {
    const category = findCategoryByIdForUser(categoryId, userId);
    if (!category || category.type !== 'expense') {
      throw new AppError('Valid expense category is required.', 400, 'INVALID_CATEGORY');
    }
  }

  const existing = findBudgetByMonthAndCategory(userId, month, categoryId ?? null);
  if (existing) {
    return editMonthlyBudget(existing.id, userId, { limitPaise });
  }
  return addMonthlyBudget(userId, { categoryId: categoryId ?? null, month, limitPaise });
}
