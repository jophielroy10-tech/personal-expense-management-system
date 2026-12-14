import { Calendar, CheckCircle2, History, PauseCircle, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import Button from '../common/Button';
import { formatINR } from '../../utils/currency';
import { formatDate } from '../../utils/date';

const STATUS_BADGE = {
  active: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  paused: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

export default function GoalCard({ goal, onContribute, onViewHistory, onEdit, onDelete }) {
  const badgeStyle = STATUS_BADGE[goal.status] || STATUS_BADGE.active;

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Target className="h-4.5 w-4.5 shrink-0 text-teal-600 dark:text-teal-400" />
              <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                {goal.name}
              </h3>
            </div>
            {goal.description ? (
              <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                {goal.description}
              </p>
            ) : null}
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${badgeStyle}`}
          >
            {goal.status === 'completed' ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : goal.status === 'paused' ? (
              <PauseCircle className="h-3 w-3" />
            ) : null}
            {goal.status}
          </span>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-teal-600 tabular-nums dark:text-teal-400">
              {goal.progressPct}% complete
            </span>
            <span className="text-slate-500 tabular-nums dark:text-slate-400">
              {goal.contributionCount || 0} contribution(s)
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                goal.status === 'completed'
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : 'bg-teal-600 dark:bg-teal-400'
              }`}
              style={{ width: `${Math.min(100, goal.progressPct)}%` }}
            />
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Allocated</dt>
            <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {formatINR(goal.currentAmountPaise)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Target</dt>
            <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {formatINR(goal.targetAmountPaise)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Remaining</dt>
            <dd className="mt-0.5 font-semibold text-teal-600 tabular-nums dark:text-teal-400">
              {formatINR(goal.remainingAmountPaise)}
            </dd>
          </div>
        </dl>

        {goal.targetDate ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
            Target date: {formatDate(goal.targetDate)}
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Button size="sm" leftIcon={Plus} onClick={() => onContribute(goal)}>
            Allocate
          </Button>
          <Button size="sm" variant="outline" leftIcon={History} onClick={() => onViewHistory(goal)}>
            History
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(goal)}
            aria-label={`Edit goal ${goal.name}`}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(goal)}
            aria-label={`Delete goal ${goal.name}`}
            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </article>
  );
}
