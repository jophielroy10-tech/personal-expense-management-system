export function calculateNetSavings(totalIncomePaise, totalExpensesPaise) {
  const income = Number(totalIncomePaise) || 0;
  const expenses = Number(totalExpensesPaise) || 0;
  return income - expenses;
}

export function calculateSavingsRate(totalIncomePaise, totalExpensesPaise) {
  const income = Number(totalIncomePaise) || 0;
  const expenses = Number(totalExpensesPaise) || 0;
  if (income <= 0) {
    return 0;
  }
  const netSavings = income - expenses;
  return Number(((netSavings / income) * 100).toFixed(1));
}

export function calculateExpenseRate(totalIncomePaise, totalExpensesPaise) {
  const income = Number(totalIncomePaise) || 0;
  const expenses = Number(totalExpensesPaise) || 0;
  if (income <= 0) {
    return 0;
  }
  return Number(((expenses / income) * 100).toFixed(1));
}

export function calculateRemainingBudgetMetrics(totalBudgetPaise, totalExpensesPaise) {
  const totalBudget = Number.isSafeInteger(totalBudgetPaise)
    ? Math.max(0, totalBudgetPaise)
    : Math.max(0, Math.round(Number(totalBudgetPaise) || 0));
  const totalExpenses = Number.isSafeInteger(totalExpensesPaise)
    ? Math.max(0, totalExpensesPaise)
    : Math.max(0, Math.round(Number(totalExpensesPaise) || 0));

  if (totalBudget <= 0) {
    return {
      totalBudget: 0,
      totalExpenses,
      remainingBudget: 0,
      budgetUsagePercentage: 0,
      isBudgetExceeded: false,
      exceededAmount: 0,
      hasBudgetConfigured: false,
    };
  }

  const isBudgetExceeded = totalExpenses > totalBudget;
  const exceededAmount = isBudgetExceeded ? totalExpenses - totalBudget : 0;
  const remainingBudget = isBudgetExceeded ? 0 : totalBudget - totalExpenses;
  const budgetUsagePercentage = Number(((totalExpenses / totalBudget) * 100).toFixed(1));

  return {
    totalBudget,
    totalExpenses,
    remainingBudget,
    budgetUsagePercentage,
    isBudgetExceeded,
    exceededAmount,
    hasBudgetConfigured: true,
  };
}
