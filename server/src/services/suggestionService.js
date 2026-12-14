import { listBudgets } from './budgetService.js';
import {
  getExpenseBreakdownByCategory,
  getMonthlyAggregatesInRange,
  getRecurringExpenseCandidates,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import { calculateNetSavings, calculateSavingsRate } from '../utils/calculations.js';
import { formatINR } from '../utils/currencyUtils.js';
import { getCurrentYearMonth, getMonthBounds } from '../utils/dateUtils.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function generateSmartSuggestions(userId) {
  const now = new Date();
  const currentMonth = getCurrentYearMonth(now);
  const currentBounds = getMonthBounds(now.getFullYear(), now.getMonth());

  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonth = `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}`;
  const prevBounds = getMonthBounds(prevDate.getFullYear(), prevDate.getMonth());

  const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, 1);
  const threeMonthsStart = `${threeMonthsAgo.getFullYear()}-${pad2(threeMonthsAgo.getMonth() + 1)}-01`;

  const allTotals = getSummaryTotals({ userId });
  const currentTotals = getSummaryTotals({
    userId,
    startDate: currentBounds.startDate,
    endDate: currentBounds.endDate,
  });
  const prevTotals = getSummaryTotals({
    userId,
    startDate: prevBounds.startDate,
    endDate: prevBounds.endDate,
  });

  const currentExpensesByCat = getExpenseBreakdownByCategory({
    userId,
    startDate: currentBounds.startDate,
    endDate: currentBounds.endDate,
  });
  const prevExpensesByCat = getExpenseBreakdownByCategory({
    userId,
    startDate: prevBounds.startDate,
    endDate: prevBounds.endDate,
  });

  const monthlyHistory = getMonthlyAggregatesInRange({
    userId,
    startDate: threeMonthsStart,
    endDate: currentBounds.endDate,
  });

  const suggestions = [];
  const prevCatMap = new Map(prevExpensesByCat.map((item) => [item.categoryId, item]));

  // Rule 0: Insufficient history handling
  if (allTotals.transactionCount === 0) {
    suggestions.push({
      id: 'insufficient-no-transactions',
      title: 'No Transaction History Recorded Yet',
      explanation:
        'Your ledger currently has 0 transactions. Suggestions require real income, expense, and budget entries before trends can be analyzed.',
      supportingFigures: {
        recordedTransactions: '0',
        activeMonth: currentMonth,
      },
      category: 'Getting Started',
      recommendedAction:
        'Log your monthly income and everyday expenses to unlock spending trend, budget alert, and savings comparisons.',
      severity: 'info',
    });

    return {
      generatedAt: new Date().toISOString(),
      historyStatus: {
        totalTransactions: 0,
        monthsWithHistory: 0,
        hasPreviousMonthData: false,
      },
      suggestions,
    };
  }

  if (prevTotals.transactionCount === 0) {
    suggestions.push({
      id: 'insufficient-previous-month',
      title: 'Limited Month-over-Month History',
      explanation: `You have ${allTotals.transactionCount} recorded transaction(s), but no records in ${prevMonth}. Comparisons against the previous month will activate once at least two months of history exist.`,
      supportingFigures: {
        totalTransactions: String(allTotals.transactionCount),
        currentMonthTransactions: String(currentTotals.transactionCount),
        previousMonth: prevMonth,
      },
      category: 'Historical Baseline',
      recommendedAction:
        'Continue logging transactions regularly so month-over-month spending and savings changes can be tracked accurately.',
      severity: 'info',
    });
  }

  // Rule 1: Expenses exceed income (current month)
  const currentNetSavings = calculateNetSavings(
    currentTotals.totalIncomePaise,
    currentTotals.totalExpensesPaise
  );
  if (
    currentTotals.totalExpensesPaise > 0 &&
    currentTotals.totalExpensesPaise > currentTotals.totalIncomePaise
  ) {
    const deficitPaise = currentTotals.totalExpensesPaise - currentTotals.totalIncomePaise;
    suggestions.push({
      id: 'deficit-current-month',
      title: 'Monthly Expenses Exceed Income',
      explanation: `In ${currentMonth}, expenses (${formatINR(
        currentTotals.totalExpensesPaise
      )}) exceed recorded income (${formatINR(
        currentTotals.totalIncomePaise
      )}) by ${formatINR(deficitPaise)}.`,
      supportingFigures: {
        monthIncome: formatINR(currentTotals.totalIncomePaise),
        monthExpenses: formatINR(currentTotals.totalExpensesPaise),
        deficit: formatINR(deficitPaise),
      },
      category: 'Cash Flow',
      recommendedAction:
        'Review discretionary categories this month or verify whether all income entries for the cycle have been recorded.',
      severity: 'critical',
    });
  }

  // Rule 2: Categories with month-over-month expense increase (>= 20% and >= ₹500)
  for (const cat of currentExpensesByCat) {
    const prevCat = prevCatMap.get(cat.categoryId);
    if (!prevCat || prevCat.totalPaise <= 0) continue;

    const deltaPaise = cat.totalPaise - prevCat.totalPaise;
    const increasePct = Number(((deltaPaise / prevCat.totalPaise) * 100).toFixed(1));

    if (increasePct >= 20 && deltaPaise >= 50000) {
      suggestions.push({
        id: `category-spike-${cat.categoryId}`,
        title: `${cat.categoryName} Spending Increased by ${increasePct}%`,
        explanation: `Your ${cat.categoryName} spending rose from ${formatINR(
          prevCat.totalPaise
        )} in ${prevMonth} to ${formatINR(cat.totalPaise)} in ${currentMonth}.`,
        supportingFigures: {
          previousMonth: formatINR(prevCat.totalPaise),
          currentMonth: formatINR(cat.totalPaise),
          increaseAmount: formatINR(deltaPaise),
          increasePercent: `${increasePct}%`,
        },
        category: cat.categoryName,
        recommendedAction: `Inspect individual ${cat.categoryName} entries in Transactions and consider setting a monthly category budget if this jump is discretionary.`,
        severity: increasePct >= 50 ? 'warning' : 'info',
      });
    }
  }

  // Rule 3: Unusually high Shopping expenses (>20% of monthly spend and >= ₹1,000)
  const shoppingCat = currentExpensesByCat.find(
    (c) => c.categoryName.toLowerCase() === 'shopping'
  );
  if (shoppingCat && currentTotals.totalExpensesPaise > 0) {
    const sharePct = Number(
      ((shoppingCat.totalPaise / currentTotals.totalExpensesPaise) * 100).toFixed(1)
    );
    if (sharePct >= 20 && shoppingCat.totalPaise >= 100000) {
      suggestions.push({
        id: 'high-shopping-share',
        title: 'Elevated Shopping Share This Month',
        explanation: `Shopping accounts for ${sharePct}% (${formatINR(
          shoppingCat.totalPaise
        )}) of your ${currentMonth} expenses across ${shoppingCat.count} transaction(s).`,
        supportingFigures: {
          shoppingSpent: formatINR(shoppingCat.totalPaise),
          totalMonthExpenses: formatINR(currentTotals.totalExpensesPaise),
          shareOfSpending: `${sharePct}%`,
        },
        category: 'Shopping',
        recommendedAction:
          'Check whether these purchases are one-off necessities or recurring discretionary buys you can defer to next month.',
        severity: sharePct >= 35 ? 'warning' : 'info',
      });
    }
  }

  // Rule 4: Decrease in monthly savings compared to previous month
  if (prevTotals.transactionCount > 0 && currentTotals.transactionCount > 0) {
    const prevNetSavings = calculateNetSavings(
      prevTotals.totalIncomePaise,
      prevTotals.totalExpensesPaise
    );
    const dropPaise = prevNetSavings - currentNetSavings;

    if (prevNetSavings > 0 && dropPaise >= 50000) {
      const currentRate = calculateSavingsRate(
        currentTotals.totalIncomePaise,
        currentTotals.totalExpensesPaise
      );
      const prevRate = calculateSavingsRate(
        prevTotals.totalIncomePaise,
        prevTotals.totalExpensesPaise
      );

      suggestions.push({
        id: 'savings-decrease',
        title: 'Net Monthly Savings Decreased',
        explanation: `Net savings dropped from ${formatINR(prevNetSavings)} (${prevRate}%) in ${prevMonth} to ${formatINR(
          currentNetSavings
        )} (${currentRate}%) in ${currentMonth}.`,
        supportingFigures: {
          previousNetSavings: formatINR(prevNetSavings),
          currentNetSavings: formatINR(currentNetSavings),
          decrease: formatINR(dropPaise),
        },
        category: 'Savings Trend',
        recommendedAction:
          'Compare your income and top expense categories between last month and this month to see what drove the difference.',
        severity: currentNetSavings < 0 ? 'critical' : 'warning',
      });
    }
  }

  // Rule 5: Budgets approaching or exceeding their limits
  const budgetOverview = listBudgets(userId, currentMonth);
  for (const budget of budgetOverview.budgets) {
    if (budget.alertLevel === 'exceeded' || budget.alertLevel === 'reached') {
      const overage = Math.max(0, budget.spentPaise - budget.limitPaise);
      suggestions.push({
        id: `budget-limit-${budget.id}`,
        title:
          budget.alertLevel === 'exceeded'
            ? `${budget.categoryName} Budget Exceeded`
            : `${budget.categoryName} Budget 100% Reached`,
        explanation: `Spending for ${budget.categoryName} in ${currentMonth} is ${formatINR(
          budget.spentPaise
        )} against a limit of ${formatINR(budget.limitPaise)} (${budget.percentageUsed}%).`,
        supportingFigures: {
          budgetLimit: formatINR(budget.limitPaise),
          spent: formatINR(budget.spentPaise),
          overBy: formatINR(overage),
        },
        category: budget.categoryName,
        recommendedAction: `Pause non-essential ${budget.categoryName} expenses for the remainder of ${currentMonth} or adjust your budget allocation if limits were underestimated.`,
        severity: 'critical',
      });
    } else if (budget.alertLevel === 'critical' || budget.alertLevel === 'warning') {
      suggestions.push({
        id: `budget-approaching-${budget.id}`,
        title: `${budget.categoryName} Budget at ${budget.percentageUsed}%`,
        explanation: `You have used ${budget.percentageUsed}% of your ${budget.categoryName} budget (${formatINR(
          budget.spentPaise
        )} of ${formatINR(budget.limitPaise)}), leaving ${formatINR(budget.remainingPaise)}.`,
        supportingFigures: {
          budgetLimit: formatINR(budget.limitPaise),
          spent: formatINR(budget.spentPaise),
          remaining: formatINR(budget.remainingPaise),
        },
        category: budget.categoryName,
        recommendedAction: `Pace remaining ${budget.categoryName} spending within ${formatINR(
          budget.remainingPaise
        )} for the rest of the month.`,
        severity: 'warning',
      });
    }
  }

  // Rule 6: Category consuming a large share (>= 35% of period expenses)
  const activeExpenses =
    currentTotals.totalExpensesPaise > 0 ? currentExpensesByCat : getExpenseBreakdownByCategory({ userId });
  const activeExpenseTotal =
    currentTotals.totalExpensesPaise > 0
      ? currentTotals.totalExpensesPaise
      : allTotals.totalExpensesPaise;

  if (activeExpenseTotal > 0 && activeExpenses.length >= 2) {
    const largest = activeExpenses[0];
    const largestShare = Number(((largest.totalPaise / activeExpenseTotal) * 100).toFixed(1));
    if (largestShare >= 35) {
      suggestions.push({
        id: `large-share-${largest.categoryId}`,
        title: `${largest.categoryName} Represents ${largestShare}% of Expenses`,
        explanation: `${largest.categoryName} is your single largest expense driver at ${formatINR(
          largest.totalPaise
        )} out of ${formatINR(activeExpenseTotal)} total expenses.`,
        supportingFigures: {
          categorySpent: formatINR(largest.totalPaise),
          totalExpenses: formatINR(activeExpenseTotal),
          sharePercent: `${largestShare}%`,
        },
        category: largest.categoryName,
        recommendedAction: `Audit individual transactions under ${largest.categoryName} to distinguish fixed obligations from avoidable spend.`,
        severity: 'info',
      });
    }
  }

  // Rule 7: Recurring expense review when >= 2 months of data exist
  if (monthlyHistory.length >= 2) {
    const recurringCandidates = getRecurringExpenseCandidates(userId);
    if (recurringCandidates.length > 0) {
      const topRecurring = recurringCandidates[0];
      suggestions.push({
        id: 'recurring-expenses-review',
        title: 'Review Recurring Expense Commitments',
        explanation: `"${topRecurring.sampleDesc}" (${topRecurring.categoryName}) appeared in ${topRecurring.distinctMonths} distinct months with an average charge of ${formatINR(
          topRecurring.avgPaise
        )}.`,
        supportingFigures: {
          recurringItem: topRecurring.sampleDesc,
          occurrences: `${topRecurring.occurrences} across ${topRecurring.distinctMonths} months`,
          averageCost: formatINR(topRecurring.avgPaise),
          totalRecorded: formatINR(topRecurring.totalPaise),
        },
        category: topRecurring.categoryName,
        recommendedAction:
          'Verify whether recurring subscriptions or repeated charges are still providing value and cancel any unused plans.',
        severity: 'info',
      });
    }
  }

  // Rule 8: Positive savings baseline if finances are healthy
  if (
    currentTotals.totalIncomePaise > 0 &&
    currentNetSavings > 0 &&
    !suggestions.some((s) => s.severity === 'critical')
  ) {
    const rate = calculateSavingsRate(
      currentTotals.totalIncomePaise,
      currentTotals.totalExpensesPaise
    );
    if (rate >= 20) {
      suggestions.push({
        id: 'healthy-savings-pace',
        title: `Healthy ${rate}% Savings Rate in ${currentMonth}`,
        explanation: `Your recorded income exceeds expenses by ${formatINR(
          currentNetSavings
        )} this month (${rate}% savings rate).`,
        supportingFigures: {
          monthIncome: formatINR(currentTotals.totalIncomePaise),
          monthExpenses: formatINR(currentTotals.totalExpensesPaise),
          netSavings: formatINR(currentNetSavings),
          savingsRate: `${rate}%`,
        },
        category: 'Savings',
        recommendedAction:
          'You can allocate surplus savings toward your active Savings Goals without affecting monthly cash flow.',
        severity: 'positive',
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    historyStatus: {
      totalTransactions: allTotals.transactionCount,
      monthsWithHistory: monthlyHistory.length,
      hasPreviousMonthData: prevTotals.transactionCount > 0,
    },
    suggestions,
  };
}
