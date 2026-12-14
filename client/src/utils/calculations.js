export function calculateSavingsRate(income, expenses) {
  const totalIncome = Number(income) || 0;
  const totalExpenses = Number(expenses) || 0;
  if (totalIncome <= 0) {
    return 0;
  }
  return Number((((totalIncome - totalExpenses) / totalIncome) * 100).toFixed(1));
}

export function calculateProgress(current, target) {
  const cur = Number(current) || 0;
  const tgt = Number(target) || 0;
  if (tgt <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((cur / tgt) * 100)));
}
