import { Link } from 'react-router-dom';
import { ChevronRight, PiggyBank, Target } from 'lucide-react';
import { calculateProgress } from '../../utils/calculations';
import { formatINR } from '../../utils/currency';

export default function SavingsOverview({ summary, goals = [] }) {
  const netSavingsPaise = summary?.netSavingsPaise || 0;
  const savingsRate = summary?.savingsRate || 0;
  const expenseRate = summary?.expenseRate || 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Savings Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Savings vs expense ratios for selected period
          </p>
        </div>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
          <PiggyBank className="h-4.5 w-4.5" aria-hidden="true" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs text-slate-500 dark:text-slate-400">Savings Rate</p>
          <p
            className={`mt-1 text-lg font-bold tabular-nums ${
              savingsRate >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {savingsRate}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs text-slate-500 dark:text-slate-400">Expense Rate</p>
          <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {expenseRate}%
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-600 dark:text-slate-300">Net Savings</span>
          <span
            className={`font-bold tabular-nums ${
              netSavingsPaise >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatINR(netSavingsPaise)}
          </span>
        </div>
      </div>

      {goals.length > 0 ? (
        <div className="mt-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Active Goals
          </p>
          {goals.slice(0, 3).map((goal) => {
            const pct = calculateProgress(goal.currentAmountPaise, goal.targetAmountPaise);
            return (
              <div key={goal.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                    <Target className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    {goal.name}
                  </span>
                  <span className="font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                    {pct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div
                    className="h-full rounded-full bg-teal-600 dark:bg-teal-400"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            No savings goals created yet.
          </span>
          <Link
            to="/goals"
            className="inline-flex items-center gap-1 font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
          >
            Create Goal
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </section>
  );
}
