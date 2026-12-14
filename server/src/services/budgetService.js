import { AppError } from '../middleware/errorMiddleware.js';
import {
  createBudget,
  deleteBudgetById,
  findBudgetByIdForUser,
  findBudgetByMonthAndCategory,
  getMonthlyBudgetLimit,
  listBudgetsWithSpending,
  updateBudgetById,
  upsertOverallMonthlyBudget,
} from '../repositories/budgetRepository.js';
import { findCategoryByIdForUser } from '../repositories/categoryRepository.js';
import { getSummaryTotals } from '../repositories/transactionRepository.js';
import {
  getAppSettings,
  updateBudgetThresholdsSetting,
} from '../repositories/userRepository.js';
import { getCurrentYearMonth, getMonthBounds } from '../utils/dateUtils.js';

function enrichBudgetRecord(row, defaultWarningPct, defaultCriticalPct) {
  const warningPct = row.warningThresholdPct ?? defaultWarningPct;
  const criticalPct = row.criticalThresholdPct ?? defaultCriticalPct;
  const limitPaise = row.limitPaise || 0;
  const spentPaise = row.spentPaise || 0;
  const remainingPaise = limitPaise - spentPaise;
  const percentageUsed =
    limitPaise > 0 ? Number(((spentPaise / limitPaise) * 100).toFixed(1)) : 0;

  let alertLevel = 'healthy';
  let alertMessage = 'Within budget';

  if (limitPaise > 0) {
    if (spentPaise > limitPaise) {
      alertLevel = 'exceeded';
      alertMessage = 'Budget exceeded';
    } else if (percentageUsed >= 100) {
      alertLevel = 'reached';
      alertMessage = '100% budget reached';
    } else if (percentageUsed >= criticalPct) {
      alertLevel = 'critical';
      alertMessage = `${criticalPct}%+ budget used`;
    } else if (percentageUsed >= warningPct) {
      alertLevel = 'warning';
      alertMessage = `${warningPct}%+ budget used`;
    }
  }

  return {
    ...row,
    spentPaise,
    remainingPaise,
    percentageUsed,
    effectiveWarningPct: warningPct,
    effectiveCriticalPct: criticalPct,
    alertLevel,
    alertMessage,
  };
}

export function getMonthlyBudgetOverview(userId, month = null) {
  const now = new Date();
  const targetMonth = month || getCurrentYearMonth(now);
  const [yearStr, monthStr] = targetMonth.split('-');
  const bounds = getMonthBounds(Number(yearStr), Number(monthStr) - 1);

  const limitPaise = getMonthlyBudgetLimit(userId, targetMonth);
  const totals = getSummaryTotals({
    userId,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
  });

  return {
    month: targetMonth,
    limitPaise,
    spentPaise: totals.totalExpensesPaise,
    remainingPaise: limitPaise > 0 ? limitPaise - totals.totalExpensesPaise : 0,
    hasBudgetConfigured: limitPaise > 0,
  };
}

export function setOverallMonthlyBudget(userId, { month, limitPaise }) {
  const targetMonth = month || getCurrentYearMonth();
  upsertOverallMonthlyBudget(userId, targetMonth, limitPaise);
  return getMonthlyBudgetOverview(userId, targetMonth);
}

export function listBudgets(userId, month = null) {
  const targetMonth = month || getCurrentYearMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) {
    throw new AppError('Month filter must be in YYYY-MM format.', 400, 'INVALID_MONTH');
  }

  const settings = getAppSettings(userId);
  const defaultWarningPct = settings?.budgetWarningPct ?? 75;
  const defaultCriticalPct = settings?.budgetCriticalPct ?? 90;

  const rawBudgets = listBudgetsWithSpending(userId, targetMonth);
  const budgets = rawBudgets.map((row) =>
    enrichBudgetRecord(row, defaultWarningPct, defaultCriticalPct)
  );

  const [yearStr, monthStr] = targetMonth.split('-');
  const bounds = getMonthBounds(Number(yearStr), Number(monthStr) - 1);
  const monthTotals = getSummaryTotals({
    userId,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
  });

  const overallBudget = budgets.find((b) => b.categoryId === null);
  const categoryBudgets = budgets.filter((b) => b.categoryId !== null);
  const totalBudgetLimitPaise = overallBudget
    ? overallBudget.limitPaise
    : categoryBudgets.reduce((sum, b) => sum + b.limitPaise, 0);

  return {
    month: targetMonth,
    thresholds: {
      warningPct: defaultWarningPct,
      criticalPct: defaultCriticalPct,
    },
    summary: {
      totalBudgetLimitPaise,
      totalMonthExpensesPaise: monthTotals.totalExpensesPaise,
      remainingOverallPaise: totalBudgetLimitPaise - monthTotals.totalExpensesPaise,
      budgetCount: budgets.length,
    },
    budgets,
  };
}

export function addMonthlyBudget(
  userId,
  { categoryId, month, limitPaise, warningThresholdPct, criticalThresholdPct }
) {
  if (categoryId !== null && categoryId !== undefined) {
    const category = findCategoryByIdForUser(categoryId, userId);
    if (!category) {
      throw new AppError('Selected category does not exist.', 404, 'CATEGORY_NOT_FOUND');
    }
    if (category.type !== 'expense') {
      throw new AppError(
        'Budgets can only be set for expense categories or as an overall budget.',
        400,
        'INVALID_CATEGORY_TYPE'
      );
    }
  }

  const existing = findBudgetByMonthAndCategory(userId, month, categoryId ?? null);
  if (existing) {
    throw new AppError(
      'A budget for this category and month already exists.',
      409,
      'DUPLICATE_BUDGET'
    );
  }

  const created = createBudget({
    userId,
    categoryId: categoryId ?? null,
    month,
    limitPaise,
    warningThresholdPct: warningThresholdPct ?? null,
    criticalThresholdPct: criticalThresholdPct ?? null,
  });

  const list = listBudgets(userId, month);
  return list.budgets.find((b) => b.id === created.id) || created;
}

export function editMonthlyBudget(
  budgetId,
  userId,
  { limitPaise, warningThresholdPct, criticalThresholdPct }
) {
  const existing = findBudgetByIdForUser(budgetId, userId);
  if (!existing) {
    throw new AppError('Budget not found.', 404, 'BUDGET_NOT_FOUND');
  }

  updateBudgetById(budgetId, userId, {
    limitPaise,
    warningThresholdPct: warningThresholdPct ?? null,
    criticalThresholdPct: criticalThresholdPct ?? null,
  });

  const list = listBudgets(userId, existing.month);
  return list.budgets.find((b) => b.id === budgetId);
}

export function removeMonthlyBudget(budgetId, userId) {
  const deleted = deleteBudgetById(budgetId, userId);
  if (!deleted) {
    throw new AppError('Budget not found.', 404, 'BUDGET_NOT_FOUND');
  }
  return { deleted: true, id: budgetId };
}

export function setBudgetThresholds(userId, { warningPct, criticalPct }) {
  const updated = updateBudgetThresholdsSetting(userId, warningPct, criticalPct);
  return {
    warningPct: updated.budgetWarningPct,
    criticalPct: updated.budgetCriticalPct,
  };
}
