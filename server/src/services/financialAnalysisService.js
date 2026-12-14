import { listBudgets } from './budgetService.js';
import { listGoals } from './goalService.js';
import { getMonthlyBudgetLimit } from '../repositories/budgetRepository.js';
import {
  getDailyExpenseTotals,
  getExpenseBreakdownByCategory,
  getMonthlyAggregatesInRange,
  getRecurringExpenseCandidates,
  getRepeatedSmallExpenses,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import {
  calculateExpenseRate,
  calculateNetSavings,
  calculateRemainingBudgetMetrics,
  calculateSavingsRate,
} from '../utils/calculations.js';
import { formatINR } from '../utils/currencyUtils.js';
import {
  getCurrentYearMonth,
  getMonthBounds,
  resolveDateRange,
} from '../utils/dateUtils.js';

const DISCRETIONARY_CATEGORIES = new Set(['shopping', 'entertainment', 'food']);

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getPreviousMonthKey(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function countPeriodDays(startDate, endDate, referenceDate = new Date()) {
  if (!startDate || !endDate) {
    return null;
  }
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const todayEnd = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const effectiveEnd = end > todayEnd ? todayEnd : end;
  if (effectiveEnd < start) {
    return 1;
  }
  return Math.max(1, Math.floor((effectiveEnd - start) / 86400000) + 1);
}

function estimateMonthsBetween(startIso, targetIso) {
  const start = new Date(`${startIso}T00:00:00`);
  const target = new Date(`${targetIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(target.getTime()) || target <= start) {
    return 0;
  }
  const diffDays = (target - start) / 86400000;
  return Math.max(1, Math.ceil(diffDays / 30));
}

export function resolveAnalysisScope({
  preset = 'this_month',
  startDate = null,
  endDate = null,
  month = null,
  year = null,
} = {}) {
  const now = new Date();

  if (month) {
    const [y, m] = month.split('-').map(Number);
    const bounds = getMonthBounds(y, m - 1);
    return {
      preset: 'month',
      month,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      label: `Month ${month}`,
    };
  }

  if (preset === 'annual' || year) {
    const targetYear = Number(year) || now.getFullYear();
    return {
      preset: 'annual',
      month: targetYear === now.getFullYear() ? getCurrentYearMonth(now) : `${targetYear}-12`,
      startDate: `${targetYear}-01-01`,
      endDate: `${targetYear}-12-31`,
      label: `Year ${targetYear}`,
      year: targetYear,
    };
  }

  const resolved = resolveDateRange(preset, startDate, endDate, now);
  const derivedMonth =
    resolved.preset === 'previous_month' && resolved.startDate
      ? resolved.startDate.slice(0, 7)
      : resolved.preset === 'custom' && resolved.endDate
      ? resolved.endDate.slice(0, 7)
      : getCurrentYearMonth(now);

  return {
    ...resolved,
    month: derivedMonth,
    label:
      resolved.startDate && resolved.endDate
        ? `${resolved.startDate} to ${resolved.endDate}`
        : 'All recorded transactions',
  };
}

export function analyzeUserFinances(userId, queryParams = {}) {
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const scope = resolveAnalysisScope(queryParams);
  const activeMonth = scope.month || getCurrentYearMonth(now);
  const prevMonth = getPreviousMonthKey(activeMonth);

  const [actY, actM] = activeMonth.split('-').map(Number);
  const activeMonthBounds = getMonthBounds(actY, actM - 1);
  const [prevY, prevM] = prevMonth.split('-').map(Number);
  const prevMonthBounds = getMonthBounds(prevY, prevM - 1);

  const allTimeTotals = getSummaryTotals({ userId });
  const periodTotals = getSummaryTotals({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  });

  const activeMonthTotals = getSummaryTotals({
    userId,
    startDate: activeMonthBounds.startDate,
    endDate: activeMonthBounds.endDate,
  });

  const prevMonthTotals = getSummaryTotals({
    userId,
    startDate: prevMonthBounds.startDate,
    endDate: prevMonthBounds.endDate,
  });

  const dailySeries = getDailyExpenseTotals({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  });
  const activeExpenseDays = dailySeries.length;
  const elapsedDays =
    countPeriodDays(scope.startDate, scope.endDate, now) || Math.max(1, activeExpenseDays);

  const dailyAverageSpendingPaise =
    periodTotals.totalExpensesPaise > 0
      ? Math.round(periodTotals.totalExpensesPaise / elapsedDays)
      : 0;

  const monthlyBudgetLimitPaise = getMonthlyBudgetLimit(userId, activeMonth);
  const remainingBudget = calculateRemainingBudgetMetrics(
    monthlyBudgetLimitPaise,
    activeMonthTotals.totalExpensesPaise
  );

  const budgetOverview = listBudgets(userId, activeMonth);

  const periodCategoriesRaw = getExpenseBreakdownByCategory({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  });

  const periodCategories = periodCategoriesRaw.map((cat) => ({
    ...cat,
    percentage:
      periodTotals.totalExpensesPaise > 0
        ? Number(((cat.totalPaise / periodTotals.totalExpensesPaise) * 100).toFixed(1))
        : 0,
  }));

  const activeMonthCategories = getExpenseBreakdownByCategory({
    userId,
    startDate: activeMonthBounds.startDate,
    endDate: activeMonthBounds.endDate,
  });
  const prevMonthCategories = getExpenseBreakdownByCategory({
    userId,
    startDate: prevMonthBounds.startDate,
    endDate: prevMonthBounds.endDate,
  });
  const prevCatMap = new Map(prevMonthCategories.map((c) => [c.categoryId, c]));

  // Trailing 6 months history for trend context
  const sixMonthsStartD = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const sixMonthsStart = `${sixMonthsStartD.getFullYear()}-${pad2(
    sixMonthsStartD.getMonth() + 1
  )}-01`;
  const monthlyHistory = getMonthlyAggregatesInRange({
    userId,
    startDate: sixMonthsStart,
    endDate: getMonthBounds(now.getFullYear(), now.getMonth()).endDate,
  }).map((row) => ({
    ...row,
    netSavingsPaise: calculateNetSavings(row.incomePaise, row.expensesPaise),
    savingsRate: calculateSavingsRate(row.incomePaise, row.expensesPaise),
  }));

  const recurringExpenses = getRecurringExpenseCandidates(userId);
  const repeatedSmallExpenses = getRepeatedSmallExpenses({
    userId,
    startDate: scope.startDate,
    endDate: scope.endDate,
  });

  // Smart Spending Patterns
  const spendingPatterns = [];

  if (periodCategories.length > 0) {
    const top = periodCategories[0];
    spendingPatterns.push({
      id: `highest-category-${top.categoryId}`,
      type: 'highest_category',
      title: `Highest Spending Category: ${top.categoryName}`,
      category: top.categoryName,
      amountPaise: top.totalPaise,
      sharePercent: top.percentage,
      whyItMatters: `${top.categoryName} represents ${top.percentage}% (${formatINR(
        top.totalPaise
      )}) of total expenses in ${scope.label}. Small reductions here produce the largest impact on monthly savings.`,
      severity: top.percentage >= 40 ? 'warning' : 'info',
    });
  }

  // Unusual category increases vs previous month
  const categoryIncreases = [];
  for (const cat of activeMonthCategories) {
    const prev = prevCatMap.get(cat.categoryId);
    if (!prev || prev.totalPaise <= 0) continue;
    const deltaPaise = cat.totalPaise - prev.totalPaise;
    const pctIncrease = Number(((deltaPaise / prev.totalPaise) * 100).toFixed(1));
    if (pctIncrease >= 20 && deltaPaise >= 50000) {
      categoryIncreases.push({
        categoryId: cat.categoryId,
        categoryName: cat.categoryName,
        previousPaise: prev.totalPaise,
        currentPaise: cat.totalPaise,
        deltaPaise,
        pctIncrease,
      });
      spendingPatterns.push({
        id: `unusual-increase-${cat.categoryId}`,
        type: 'unusual_increase',
        title: `Unusual Increase in ${cat.categoryName} (+${pctIncrease}%)`,
        category: cat.categoryName,
        amountPaise: deltaPaise,
        sharePercent: pctIncrease,
        whyItMatters: `${cat.categoryName} jumped from ${formatINR(
          prev.totalPaise
        )} in ${prevMonth} to ${formatINR(
          cat.totalPaise
        )} in ${activeMonth}. Checking whether this was a one-off or a habit shift prevents permanent budget creep.`,
        severity: pctIncrease >= 50 ? 'warning' : 'info',
      });
    }
  }

  // Repeated small expenses
  for (const item of repeatedSmallExpenses.slice(0, 2)) {
    spendingPatterns.push({
      id: `repeated-small-${item.categoryId}-${item.groupKey}`,
      type: 'repeated_small_expense',
      title: `Repeated Small Expense: ${item.label}`,
      category: item.categoryName,
      amountPaise: item.totalPaise,
      occurrences: item.occurrences,
      whyItMatters: `${item.occurrences} small transactions averaging ${formatINR(
        item.avgPaise
      )} added up to ${formatINR(
        item.totalPaise
      )}. Frequent low-value spends often go unnoticed while quietly eroding monthly savings.`,
      severity: item.totalPaise >= 150000 ? 'warning' : 'info',
    });
  }

  // Potentially reducible discretionary expenses
  const reducibleCategories = periodCategories
    .filter((c) => DISCRETIONARY_CATEGORIES.has(c.categoryName.toLowerCase()))
    .map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      totalPaise: c.totalPaise,
      percentage: c.percentage,
      suggestedTrim10PctPaise: Math.round(c.totalPaise * 0.1),
    }));

  if (reducibleCategories.length > 0 && periodTotals.totalExpensesPaise > 0) {
    const primaryReducible = reducibleCategories[0];
    spendingPatterns.push({
      id: `reducible-${primaryReducible.categoryId}`,
      type: 'reducible_category',
      title: `Potential Savings Opportunity in ${primaryReducible.categoryName}`,
      category: primaryReducible.categoryName,
      amountPaise: primaryReducible.totalPaise,
      sharePercent: primaryReducible.percentage,
      whyItMatters: `${primaryReducible.categoryName} is typically discretionary. Trimming even 10% (${formatINR(
        primaryReducible.suggestedTrim10PctPaise
      )}) would directly expand your monthly surplus.`,
      severity: 'info',
    });
  }

  // Monthly overspending check
  if (
    activeMonthTotals.totalExpensesPaise > 0 &&
    activeMonthTotals.totalExpensesPaise > activeMonthTotals.totalIncomePaise
  ) {
    const deficit = activeMonthTotals.totalExpensesPaise - activeMonthTotals.totalIncomePaise;
    spendingPatterns.push({
      id: `monthly-overspending-${activeMonth}`,
      type: 'overspending',
      title: `Monthly Overspending in ${activeMonth}`,
      category: 'Cash Flow',
      amountPaise: deficit,
      whyItMatters: `Expenses (${formatINR(
        activeMonthTotals.totalExpensesPaise
      )}) exceed recorded income (${formatINR(
        activeMonthTotals.totalIncomePaise
      )}) by ${formatINR(deficit)}, drawing down prior savings.`,
      severity: 'critical',
    });
  }

  // Savings Goals Intelligence
  const goalsOverview = listGoals(userId);
  const currentMonthlySurplusPaise = Math.max(
    0,
    calculateNetSavings(activeMonthTotals.totalIncomePaise, activeMonthTotals.totalExpensesPaise)
  );

  const goalIntelligence = goalsOverview.goals.map((goal) => {
    const remainingPaise = goal.remainingAmountPaise;
    let estimatedMonthsToGoal = null;
    if (remainingPaise === 0) {
      estimatedMonthsToGoal = 0;
    } else if (goal.currentAmountPaise > 0 && goal.contributionCount > 0) {
      const monthlyPace = Math.max(
        Math.round(goal.currentAmountPaise / Math.max(1, goal.contributionCount)),
        currentMonthlySurplusPaise > 0 ? Math.round(currentMonthlySurplusPaise * 0.4) : 0
      );
      if (monthlyPace > 0) {
        estimatedMonthsToGoal = Math.ceil(remainingPaise / monthlyPace);
      }
    } else if (currentMonthlySurplusPaise > 0) {
      const conservativeAllocation = Math.max(10000, Math.round(currentMonthlySurplusPaise * 0.4));
      estimatedMonthsToGoal = Math.ceil(remainingPaise / conservativeAllocation);
    }

    let requiredMonthlyPaise = null;
    let monthsUntilTarget = null;
    let isFallingBehind = false;
    let advice = '';

    if (goal.status === 'completed' || remainingPaise === 0) {
      advice = 'Goal target is 100% funded.';
    } else if (goal.targetDate) {
      monthsUntilTarget = estimateMonthsBetween(todayIso, goal.targetDate);
      if (monthsUntilTarget === 0) {
        isFallingBehind = true;
        requiredMonthlyPaise = remainingPaise;
        advice = `Target date (${goal.targetDate}) has arrived or passed with ${formatINR(
          remainingPaise
        )} remaining. Consider extending the target date or allocating available surplus.`;
      } else {
        requiredMonthlyPaise = Math.ceil(remainingPaise / monthsUntilTarget);
        if (currentMonthlySurplusPaise < requiredMonthlyPaise) {
          isFallingBehind = true;
          const shortfall = requiredMonthlyPaise - currentMonthlySurplusPaise;
          advice = `Needs ${formatINR(
            requiredMonthlyPaise
          )}/month to reach by ${goal.targetDate}, which exceeds your current monthly net surplus (${formatINR(
            currentMonthlySurplusPaise
          )}) by ${formatINR(shortfall)}. Trim discretionary spend or extend the deadline.`;
        } else {
          advice = `On track if you allocate ${formatINR(
            requiredMonthlyPaise
          )}/month from your ${formatINR(currentMonthlySurplusPaise)} monthly surplus.`;
        }
      }
    } else {
      const recommendedMonthly =
        currentMonthlySurplusPaise > 0
          ? Math.min(remainingPaise, Math.max(50000, Math.round(currentMonthlySurplusPaise * 0.35)))
          : null;
      requiredMonthlyPaise = recommendedMonthly;
      advice = recommendedMonthly
        ? `Allocating ${formatINR(
            recommendedMonthly
          )}/month would fund this goal in approximately ${Math.ceil(
            remainingPaise / recommendedMonthly
          )} month(s).`
        : 'Record monthly income surplus or set a target date to calculate a monthly contribution schedule.';
    }

    return {
      ...goal,
      estimatedMonthsToGoal,
      monthsUntilTarget,
      requiredMonthlyPaise,
      isFallingBehind,
      advice,
    };
  });

  // Actionable Personalized Recommendations (Section 4)
  const recommendations = [];

  if (periodTotals.transactionCount === 0) {
    recommendations.push({
      id: 'rec-start-logging',
      title: 'Begin Logging Income and Daily Expenses',
      explanation:
        'Your ledger currently has no recorded transactions for this period, so automated calculations cannot identify spending patterns yet.',
      supportingFigures: {
        transactionsInPeriod: '0',
        activeScope: scope.label,
      },
      expectedSavingsPaise: null,
      priority: 'medium',
      category: 'Baseline Setup',
      practicalAction:
        'Add your monthly income and recent expenses so the AI Financial Advisor can compute exact savings capacity and forecasts.',
      isEstimate: false,
    });
  } else {
    // 1. How much to save this month
    const targetSave20Pct = Math.round(activeMonthTotals.totalIncomePaise * 0.2);
    if (activeMonthTotals.totalIncomePaise > 0) {
      const currentNet = calculateNetSavings(
        activeMonthTotals.totalIncomePaise,
        activeMonthTotals.totalExpensesPaise
      );
      if (currentNet < 0) {
        recommendations.push({
          id: 'rec-restore-positive-savings',
          title: 'Eliminate Monthly Cash-Flow Deficit',
          explanation: `Expenses exceed income by ${formatINR(
            Math.abs(currentNet)
          )} in ${activeMonth}. Stopping discretionary outflow is the immediate priority before allocating new savings.`,
          supportingFigures: {
            monthIncome: formatINR(activeMonthTotals.totalIncomePaise),
            monthExpenses: formatINR(activeMonthTotals.totalExpensesPaise),
            deficit: formatINR(Math.abs(currentNet)),
          },
          expectedSavingsPaise: Math.abs(currentNet),
          priority: 'high',
          category: 'Cash Flow',
          practicalAction: `Review your highest spending category (${
            activeMonthCategories[0]?.categoryName || 'Expenses'
          }) and pause non-essential purchases until income covers expenses.`,
          isEstimate: true,
        });
      } else {
        const realisticSaveTarget = Math.max(currentNet, targetSave20Pct);
        const allocateToGoals =
          goalIntelligence.some((g) => g.status === 'active')
            ? Math.round(currentNet * 0.5)
            : Math.round(currentNet * 0.6);

        recommendations.push({
          id: 'rec-monthly-savings-plan',
          title: `Target Saving ${formatINR(currentNet)} (${calculateSavingsRate(
            activeMonthTotals.totalIncomePaise,
            activeMonthTotals.totalExpensesPaise
          )}%) This Month`,
          explanation: `Based on ${activeMonth} income (${formatINR(
            activeMonthTotals.totalIncomePaise
          )}) and expenses (${formatINR(
            activeMonthTotals.totalExpensesPaise
          )}), you currently retain ${formatINR(currentNet)}.`,
          supportingFigures: {
            currentSurplus: formatINR(currentNet),
            benchmark20Pct: formatINR(realisticSaveTarget),
            suggestedGoalAllocation: formatINR(allocateToGoals),
          },
          expectedSavingsPaise: currentNet,
          priority: currentNet < targetSave20Pct ? 'medium' : 'low',
          category: 'Savings Plan',
          practicalAction: `Allocate ${formatINR(
            allocateToGoals
          )} toward Savings Goals and keep ${formatINR(
            currentNet - allocateToGoals
          )} as liquid cash buffer.`,
          isEstimate: true,
        });
      }
    }

    // 2. Reducible category recommendation
    if (reducibleCategories.length > 0 && reducibleCategories[0].totalPaise >= 50000) {
      const cat = reducibleCategories[0];
      const trim15 = Math.round(cat.totalPaise * 0.15);
      recommendations.push({
        id: `rec-reduce-${cat.categoryId}`,
        title: `Trim ${cat.categoryName} Spending by ~15%`,
        explanation: `${cat.categoryName} is ${cat.percentage}% (${formatINR(
          cat.totalPaise
        )}) of your ${scope.label} expenses.`,
        supportingFigures: {
          categorySpent: formatINR(cat.totalPaise),
          shareOfExpenses: `${cat.percentage}%`,
          estimated15PctTrim: formatINR(trim15),
        },
        expectedSavingsPaise: trim15,
        priority: cat.percentage >= 30 ? 'high' : 'medium',
        category: cat.categoryName,
        practicalAction: `Cap ${cat.categoryName} at ${formatINR(
          cat.totalPaise - trim15
        )} next cycle to free up an estimated ${formatINR(trim15)}.`,
        isEstimate: true,
      });
    }

    // 3. Remaining budget pacing recommendation
    if (remainingBudget.hasBudgetConfigured) {
      const daysInMonth = new Date(actY, actM, 0).getDate();
      const remainingDays =
        activeMonth === getCurrentYearMonth(now)
          ? Math.max(1, daysInMonth - now.getDate() + 1)
          : daysInMonth;
      const safeDailyAllowance = remainingBudget.isBudgetExceeded
        ? 0
        : Math.floor(remainingBudget.remainingBudget / remainingDays);

      recommendations.push({
        id: `rec-budget-pacing-${activeMonth}`,
        title: remainingBudget.isBudgetExceeded
          ? `Monthly Budget Exceeded by ${formatINR(remainingBudget.exceededAmount)}`
          : `Pace Remaining Budget at ${formatINR(safeDailyAllowance)}/day`,
        explanation: remainingBudget.isBudgetExceeded
          ? `You have spent ${formatINR(remainingBudget.totalExpenses)} against a ${formatINR(
              remainingBudget.totalBudget
            )} budget in ${activeMonth}.`
          : `You have ${formatINR(remainingBudget.remainingBudget)} left out of ${formatINR(
              remainingBudget.totalBudget
            )} across ${remainingDays} remaining day(s) in ${activeMonth}.`,
        supportingFigures: {
          budgetLimit: formatINR(remainingBudget.totalBudget),
          spentSoFar: formatINR(remainingBudget.totalExpenses),
          dailyAllowance: formatINR(safeDailyAllowance),
        },
        expectedSavingsPaise: remainingBudget.isBudgetExceeded
          ? remainingBudget.exceededAmount
          : null,
        priority: remainingBudget.isBudgetExceeded
          ? 'high'
          : remainingBudget.budgetUsagePercentage >= 80
          ? 'medium'
          : 'low',
        category: 'Monthly Budget',
        practicalAction: remainingBudget.isBudgetExceeded
          ? 'Freeze discretionary expenses for the rest of the month or review whether your monthly budget limit needs adjustment.'
          : `Keep daily discretionary spending under ${formatINR(
              safeDailyAllowance
            )} to finish ${activeMonth} within budget.`,
        isEstimate: false,
      });
    }

    // 4. Repeated small expenses
    if (repeatedSmallExpenses.length > 0) {
      const small = repeatedSmallExpenses[0];
      const halvingSavings = Math.round(small.totalPaise * 0.5);
      recommendations.push({
        id: `rec-small-habits-${small.categoryId}`,
        title: `Consolidate Repeated ${small.label} Purchases`,
        explanation: `${small.occurrences} small transactions under ${small.categoryName} totaled ${formatINR(
          small.totalPaise
        )}.`,
        supportingFigures: {
          occurrences: String(small.occurrences),
          averageTicket: formatINR(small.avgPaise),
          totalSpent: formatINR(small.totalPaise),
        },
        expectedSavingsPaise: halvingSavings,
        priority: 'medium',
        category: small.categoryName,
        practicalAction: `Reducing frequency by half could save an estimated ${formatINR(
          halvingSavings
        )} without eliminating the habit completely.`,
        isEstimate: true,
      });
    }

    // 5. Goal acceleration recommendation
    const behindGoal = goalIntelligence.find((g) => g.isFallingBehind);
    if (behindGoal) {
      recommendations.push({
        id: `rec-goal-behind-${behindGoal.id}`,
        title: `Adjust Funding Plan for "${behindGoal.name}"`,
        explanation: behindGoal.advice,
        supportingFigures: {
          remainingNeeded: formatINR(behindGoal.remainingAmountPaise),
          requiredPerMonth: behindGoal.requiredMonthlyPaise
            ? formatINR(behindGoal.requiredMonthlyPaise)
            : 'N/A',
          currentProgress: `${behindGoal.progressPct}%`,
        },
        expectedSavingsPaise: null,
        priority: 'high',
        category: 'Savings Goals',
        practicalAction:
          'Redirect part of your reducible category spend or extend the goal target date in Savings Goals.',
        isEstimate: true,
      });
    }
  }

  return {
    scope: {
      ...scope,
      activeMonth,
      previousMonth: prevMonth,
      elapsedDays,
      activeExpenseDays,
    },
    hasData: allTimeTotals.transactionCount > 0,
    hasPeriodData: periodTotals.transactionCount > 0,
    totals: {
      allTimeTransactions: allTimeTotals.transactionCount,
      periodIncomePaise: periodTotals.totalIncomePaise,
      periodExpensesPaise: periodTotals.totalExpensesPaise,
      periodNetSavingsPaise: calculateNetSavings(
        periodTotals.totalIncomePaise,
        periodTotals.totalExpensesPaise
      ),
      periodSavingsRate: calculateSavingsRate(
        periodTotals.totalIncomePaise,
        periodTotals.totalExpensesPaise
      ),
      periodExpenseRate: calculateExpenseRate(
        periodTotals.totalIncomePaise,
        periodTotals.totalExpensesPaise
      ),
      monthlyIncomePaise: activeMonthTotals.totalIncomePaise,
      monthlyExpensesPaise: activeMonthTotals.totalExpensesPaise,
      monthlyNetSavingsPaise: calculateNetSavings(
        activeMonthTotals.totalIncomePaise,
        activeMonthTotals.totalExpensesPaise
      ),
      dailyAverageSpendingPaise,
    },
    monthComparison: {
      activeMonth,
      previousMonth: prevMonth,
      hasPreviousData: prevMonthTotals.transactionCount > 0,
      incomeDeltaPaise: activeMonthTotals.totalIncomePaise - prevMonthTotals.totalIncomePaise,
      expenseDeltaPaise: activeMonthTotals.totalExpensesPaise - prevMonthTotals.totalExpensesPaise,
      savingsDeltaPaise:
        calculateNetSavings(
          activeMonthTotals.totalIncomePaise,
          activeMonthTotals.totalExpensesPaise
        ) -
        calculateNetSavings(
          prevMonthTotals.totalIncomePaise,
          prevMonthTotals.totalExpensesPaise
        ),
    },
    remainingBudget: {
      month: activeMonth,
      ...remainingBudget,
    },
    budgetUtilisation: budgetOverview.budgets,
    categoryBreakdown: periodCategories,
    reducibleCategories,
    categoryIncreases,
    recurringExpenses,
    repeatedSmallExpenses,
    monthlyHistory,
    goalIntelligence,
    spendingPatterns,
    recommendations,
  };
}
