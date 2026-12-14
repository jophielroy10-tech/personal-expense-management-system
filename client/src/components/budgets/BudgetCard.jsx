import { AlertTriangle, CheckCircle2, Pencil, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/currency';

const ALERT_STYLES = {
  healthy: {
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    bar: 'bg-teal-600 dark:bg-teal-400',
  },
  warning: {
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    bar: 'bg-amber-500 dark:bg-amber-400',
  },
  critical: {
    badge: 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
    bar: 'bg-orange-500 dark:bg-orange-400',
  },
  reached: {
    badge: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    bar: 'bg-rose-600 dark:bg-rose-400',
  },
  exceeded: {
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300',
    bar: 'bg-rose-600 dark:bg-rose-500',
  },
};

export default function BudgetCard({ budget, onEdit, onDelete }) {
  const style = ALERT_STYLES[budget.alertLevel] || ALERT_STYLES.healthy;
  const barWidth = Math.min(100, Math.max(0, budget.percentageUsed));
  const isOver = budget.remainingPaise < 0;

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: budget.categoryColor || '#0d9488' }}
              />
              <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                {budget.categoryName}
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Month {budget.month} • Alerts at {budget.effectiveWarningPct}% / {budget.effectiveCriticalPct}%
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(budget)}
              aria-label={`Edit ${budget.categoryName} budget`}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(budget)}
              aria-label={`Delete ${budget.categoryName} budget`}
              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600 tabular-nums dark:text-slate-300">
              {budget.percentageUsed}% used
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${style.badge}`}
            >
              {budget.alertLevel === 'healthy' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
              {budget.alertMessage}
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
              style={{ width: `${barWidth}%` }}
            />
          </div>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800">
        <div>
          <dt className="text-slate-500 dark:text-slate-400">Budget</dt>
          <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {formatINR(budget.limitPaise)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500 dark:text-slate-400">Spent</dt>
          <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {formatINR(budget.spentPaise)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500 dark:text-slate-400">{isOver ? 'Exceeded' : 'Remaining'}</dt>
          <dd
            className={`mt-0.5 font-semibold tabular-nums ${
              isOver
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatINR(Math.abs(budget.remainingPaise))}
          </dd>
        </div>
      </dl>
    </article>
  );
}
