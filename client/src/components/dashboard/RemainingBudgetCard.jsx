import { AlertTriangle, CheckCircle2, PiggyBank, SlidersHorizontal } from 'lucide-react';
import Button from '../common/Button';
import { formatINR } from '../../utils/currency';

function getProgressAppearance(percentage, isBudgetExceeded) {
  if (isBudgetExceeded) {
    return {
      barClass: 'bg-rose-600 dark:bg-rose-500',
      badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
      statusText: 'Budget exceeded',
    };
  }
  if (percentage >= 100) {
    return {
      barClass: 'bg-rose-500 dark:bg-rose-400',
      badgeClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
      statusText: '100% budget reached',
    };
  }
  if (percentage >= 90) {
    return {
      barClass: 'bg-orange-500 dark:bg-orange-400',
      badgeClass: 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
      statusText: 'Approaching limit',
    };
  }
  if (percentage >= 75) {
    return {
      barClass: 'bg-amber-500 dark:bg-amber-400',
      badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
      statusText: '75%+ budget used',
    };
  }
  return {
    barClass: 'bg-teal-600 dark:bg-teal-400',
    badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    statusText: 'On track',
  };
}

export default function RemainingBudgetCard({
  budgetData,
  selectedMonth,
  onMonthChange,
  onConfigureBudget,
}) {
  const totalBudget = budgetData?.totalBudget || 0;
  const totalExpenses = budgetData?.totalExpenses || 0;
  const remainingBudget = budgetData?.remainingBudget || 0;
  const budgetUsagePercentage = budgetData?.budgetUsagePercentage || 0;
  const isBudgetExceeded = Boolean(budgetData?.isBudgetExceeded);
  const exceededAmount = budgetData?.exceededAmount || 0;
  const hasBudgetConfigured = Boolean(budgetData?.hasBudgetConfigured);

  const appearance = getProgressAppearance(budgetUsagePercentage, isBudgetExceeded);
  const barWidth = hasBudgetConfigured
    ? Math.min(100, Math.max(0, budgetUsagePercentage))
    : 0;

  return (
    <section
      aria-label="Remaining Budget"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
            <PiggyBank className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Remaining Budget
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Monthly budget tracking for {selectedMonth}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="month"
            aria-label="Select budget month"
            value={selectedMonth}
            onChange={(e) => onMonthChange(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <Button
            size="sm"
            variant="outline"
            leftIcon={SlidersHorizontal}
            onClick={onConfigureBudget}
          >
            {hasBudgetConfigured ? 'Edit Budget' : 'Set Budget'}
          </Button>
        </div>
      </div>

      {!hasBudgetConfigured ? (
        <div className="mt-5 flex flex-col justify-between gap-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40">
          <div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No monthly budget configured for {selectedMonth}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Total expenses recorded in {selectedMonth}:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatINR(totalExpenses)}
              </span>
            </p>
          </div>
          <Button size="sm" onClick={onConfigureBudget}>
            Set Budget for {selectedMonth}
          </Button>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {isBudgetExceeded ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <span className="font-semibold">Monthly budget exceeded:</span> Expenses for{' '}
                {selectedMonth} have exceeded your {formatINR(totalBudget)} budget by{' '}
                <span className="font-bold tabular-nums">{formatINR(exceededAmount)}</span>.
              </div>
            </div>
          ) : null}

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-600 tabular-nums dark:text-slate-300">
                Budget Usage: <span className="font-bold">{budgetUsagePercentage}%</span>
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${appearance.badgeClass}`}
              >
                {isBudgetExceeded || budgetUsagePercentage >= 75 ? (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {appearance.statusText}
              </span>
            </div>

            <div
              className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              role="progressbar"
              aria-valuenow={Math.min(100, Math.round(budgetUsagePercentage))}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Monthly budget usage percentage"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${appearance.barClass}`}
                style={{ width: `${barWidth}%` }}
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Total Monthly Budget</dt>
              <dd className="mt-1 text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatINR(totalBudget)}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Total Expenses</dt>
              <dd className="mt-1 text-base font-bold text-rose-600 tabular-nums dark:text-rose-400">
                {formatINR(totalExpenses)}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <dt className="text-xs text-slate-500 dark:text-slate-400">
                {isBudgetExceeded ? 'Exceeded Amount' : 'Remaining Budget'}
              </dt>
              <dd
                className={`mt-1 text-base font-bold tabular-nums ${
                  isBudgetExceeded
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isBudgetExceeded ? formatINR(exceededAmount) : formatINR(remainingBudget)}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Budget Usage</dt>
              <dd className="mt-1 text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {budgetUsagePercentage}%
              </dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
