import { AppError } from '../middleware/errorMiddleware.js';
import {
  getAvailableTransactionYears,
  getExpenseBreakdownByCategory,
  getMonthlyAggregatesInRange,
  getSummaryTotals,
} from '../repositories/transactionRepository.js';
import {
  calculateExpenseRate,
  calculateNetSavings,
  calculateSavingsRate,
} from '../utils/calculations.js';
import { paiseToRupees } from '../utils/currencyUtils.js';
import { getMonthBounds, resolveDateRange } from '../utils/dateUtils.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildMonthSlots(startYear, startMonthIndex, endYear, endMonthIndex) {
  const slots = [];
  let y = startYear;
  let m = startMonthIndex;

  while (y < endYear || (y === endYear && m <= endMonthIndex)) {
    const key = `${y}-${pad2(m + 1)}`;
    const date = new Date(y, m, 1);
    slots.push({
      month: key,
      label: date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
    });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return slots;
}

function resolveAnalyticsRange({ year, month, preset = 'this_month', startDate, endDate }) {
  const now = new Date();

  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new AppError('Month filter must be in YYYY-MM format.', 400, 'INVALID_MONTH');
    }
    const [y, m] = month.split('-').map(Number);
    const bounds = getMonthBounds(y, m - 1);
    return {
      mode: 'month',
      selectedYear: y,
      selectedMonth: month,
      preset: 'month',
      startDate: bounds.startDate,
      endDate: bounds.endDate,
    };
  }

  if (year) {
    const numericYear = Number(year);
    if (!Number.isInteger(numericYear) || numericYear < 1970 || numericYear > 2100) {
      throw new AppError('Year must be a valid 4-digit integer.', 400, 'INVALID_YEAR');
    }
    return {
      mode: 'year',
      selectedYear: numericYear,
      selectedMonth: null,
      preset: 'year',
      startDate: `${numericYear}-01-01`,
      endDate: `${numericYear}-12-31`,
    };
  }

  const resolved = resolveDateRange(preset, startDate, endDate, now);
  const derivedYear = resolved.startDate
    ? Number(resolved.startDate.slice(0, 4))
    : now.getFullYear();

  return {
    mode: resolved.preset,
    selectedYear: derivedYear,
    selectedMonth: null,
    ...resolved,
  };
}

function buildAnnualOverview(userId, year) {
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;
  const rows = getMonthlyAggregatesInRange({ userId, startDate, endDate });
  const rowMap = new Map(rows.map((r) => [r.month, r]));

  const slots = buildMonthSlots(year, 0, year, 11);
  let totalIncomePaise = 0;
  let totalExpensesPaise = 0;
  let totalTransactions = 0;

  const months = slots.map(({ month, label }) => {
    const row = rowMap.get(month);
    const incomePaise = row?.incomePaise || 0;
    const expensesPaise = row?.expensesPaise || 0;
    const netSavingsPaise = calculateNetSavings(incomePaise, expensesPaise);

    totalIncomePaise += incomePaise;
    totalExpensesPaise += expensesPaise;
    totalTransactions += row?.transactionCount || 0;

    return {
      month,
      label,
      incomePaise,
      expensesPaise,
      netSavingsPaise,
      savingsRate: calculateSavingsRate(incomePaise, expensesPaise),
      income: paiseToRupees(incomePaise),
      expenses: paiseToRupees(expensesPaise),
      netSavings: paiseToRupees(netSavingsPaise),
    };
  });

  return {
    year,
    totalIncomePaise,
    totalExpensesPaise,
    netSavingsPaise: calculateNetSavings(totalIncomePaise, totalExpensesPaise),
    savingsRate: calculateSavingsRate(totalIncomePaise, totalExpensesPaise),
    expenseRate: calculateExpenseRate(totalIncomePaise, totalExpensesPaise),
    transactionCount: totalTransactions,
    months,
  };
}

export function getMonthlyAnalytics({
  userId,
  year = null,
  month = null,
  preset = 'this_month',
  startDate = null,
  endDate = null,
}) {
  const now = new Date();
  const range = resolveAnalyticsRange({ year, month, preset, startDate, endDate });

  const periodTotals = getSummaryTotals({
    userId,
    startDate: range.startDate,
    endDate: range.endDate,
  });

  const netSavingsPaise = calculateNetSavings(
    periodTotals.totalIncomePaise,
    periodTotals.totalExpensesPaise
  );

  // Determine chart month range: full selected year, or trailing 6 months, or custom bounds
  let chartStart;
  let chartEnd;
  let slots;

  if (range.mode === 'year') {
    chartStart = `${range.selectedYear}-01-01`;
    chartEnd = `${range.selectedYear}-12-31`;
    slots = buildMonthSlots(range.selectedYear, 0, range.selectedYear, 11);
  } else if (range.mode === 'custom' && range.startDate && range.endDate) {
    chartStart = range.startDate;
    chartEnd = range.endDate;
    const [sy, sm] = range.startDate.split('-').map(Number);
    const [ey, em] = range.endDate.split('-').map(Number);
    slots = buildMonthSlots(sy, sm - 1, ey, em - 1);
  } else if (range.mode === 'month' && range.selectedMonth) {
    const [my, mm] = range.selectedMonth.split('-').map(Number);
    const startD = new Date(my, mm - 6, 1);
    const endD = new Date(my, mm - 1, 1);
    chartStart = `${startD.getFullYear()}-${pad2(startD.getMonth() + 1)}-01`;
    chartEnd = getMonthBounds(my, mm - 1).endDate;
    slots = buildMonthSlots(
      startD.getFullYear(),
      startD.getMonth(),
      endD.getFullYear(),
      endD.getMonth()
    );
  } else {
    const startD = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    chartStart = `${startD.getFullYear()}-${pad2(startD.getMonth() + 1)}-01`;
    chartEnd = getMonthBounds(now.getFullYear(), now.getMonth()).endDate;
    slots = buildMonthSlots(
      startD.getFullYear(),
      startD.getMonth(),
      now.getFullYear(),
      now.getMonth()
    );
  }

  const rawMonthlyRows = getMonthlyAggregatesInRange({
    userId,
    startDate: chartStart,
    endDate: chartEnd,
  });
  const monthlyMap = new Map(rawMonthlyRows.map((r) => [r.month, r]));

  let cumulativeSavingsPaise = 0;
  const monthlySeries = slots.map(({ month: mKey, label }) => {
    const row = monthlyMap.get(mKey);
    const incomePaise = row?.incomePaise || 0;
    const expensesPaise = row?.expensesPaise || 0;
    const monthNetPaise = calculateNetSavings(incomePaise, expensesPaise);
    cumulativeSavingsPaise += monthNetPaise;

    return {
      month: mKey,
      label,
      incomePaise,
      expensesPaise,
      netSavingsPaise: monthNetPaise,
      cumulativeSavingsPaise,
      savingsRate: calculateSavingsRate(incomePaise, expensesPaise),
      income: paiseToRupees(incomePaise),
      expenses: paiseToRupees(expensesPaise),
      netSavings: paiseToRupees(monthNetPaise),
      cumulativeSavings: paiseToRupees(cumulativeSavingsPaise),
    };
  });

  // Month-over-month comparison relative to selected month or current calendar month
  const targetMonthStr =
    range.selectedMonth || `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const [ty, tm] = targetMonthStr.split('-').map(Number);
  const currentMonthBounds = getMonthBounds(ty, tm - 1);
  const prevMonthDate = new Date(ty, tm - 2, 1);
  const prevMonthStr = `${prevMonthDate.getFullYear()}-${pad2(prevMonthDate.getMonth() + 1)}`;
  const prevMonthBounds = getMonthBounds(prevMonthDate.getFullYear(), prevMonthDate.getMonth());

  const currentTotals = getSummaryTotals({
    userId,
    startDate: currentMonthBounds.startDate,
    endDate: currentMonthBounds.endDate,
  });
  const prevTotals = getSummaryTotals({
    userId,
    startDate: prevMonthBounds.startDate,
    endDate: prevMonthBounds.endDate,
  });

  const currentNet = calculateNetSavings(
    currentTotals.totalIncomePaise,
    currentTotals.totalExpensesPaise
  );
  const prevNet = calculateNetSavings(
    prevTotals.totalIncomePaise,
    prevTotals.totalExpensesPaise
  );

  const calcPctDelta = (curr, prev) => {
    if (prev === 0) return null;
    return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(1));
  };

  const availableYearsSet = new Set([now.getFullYear(), ...getAvailableTransactionYears(userId)]);
  const availableYears = Array.from(availableYearsSet).sort((a, b) => b - a);

  return {
    dateRange: range,
    availableYears,
    summary: {
      totalIncomePaise: periodTotals.totalIncomePaise,
      totalExpensesPaise: periodTotals.totalExpensesPaise,
      netSavingsPaise,
      savingsRate: calculateSavingsRate(
        periodTotals.totalIncomePaise,
        periodTotals.totalExpensesPaise
      ),
      expenseRate: calculateExpenseRate(
        periodTotals.totalIncomePaise,
        periodTotals.totalExpensesPaise
      ),
      transactionCount: periodTotals.transactionCount,
    },
    monthlySeries,
    monthOverMonth: {
      currentMonth: targetMonthStr,
      previousMonth: prevMonthStr,
      hasPreviousData: prevTotals.transactionCount > 0,
      currentIncomePaise: currentTotals.totalIncomePaise,
      previousIncomePaise: prevTotals.totalIncomePaise,
      incomeDeltaPaise: currentTotals.totalIncomePaise - prevTotals.totalIncomePaise,
      incomeDeltaPct: calcPctDelta(
        currentTotals.totalIncomePaise,
        prevTotals.totalIncomePaise
      ),
      currentExpensesPaise: currentTotals.totalExpensesPaise,
      previousExpensesPaise: prevTotals.totalExpensesPaise,
      expenseDeltaPaise: currentTotals.totalExpensesPaise - prevTotals.totalExpensesPaise,
      expenseDeltaPct: calcPctDelta(
        currentTotals.totalExpensesPaise,
        prevTotals.totalExpensesPaise
      ),
      currentNetSavingsPaise: currentNet,
      previousNetSavingsPaise: prevNet,
      savingsDeltaPaise: currentNet - prevNet,
    },
    annualOverview: buildAnnualOverview(userId, range.selectedYear),
  };
}

export function getCategoryAnalytics({
  userId,
  year = null,
  month = null,
  preset = 'this_month',
  startDate = null,
  endDate = null,
}) {
  const range = resolveAnalyticsRange({ year, month, preset, startDate, endDate });
  const rows = getExpenseBreakdownByCategory({
    userId,
    startDate: range.startDate,
    endDate: range.endDate,
  });

  const totalExpensesPaise = rows.reduce((sum, item) => sum + item.totalPaise, 0);

  const categories = rows.map((item) => ({
    ...item,
    amount: paiseToRupees(item.totalPaise),
    percentage:
      totalExpensesPaise > 0
        ? Number(((item.totalPaise / totalExpensesPaise) * 100).toFixed(1))
        : 0,
  }));

  return {
    dateRange: range,
    totalExpensesPaise,
    highestCategory: categories[0] || null,
    categories,
  };
}
