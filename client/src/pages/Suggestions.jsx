import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Lightbulb,
  RefreshCw,
} from 'lucide-react';
import Button from '../components/common/Button';
import EmptyState from '../components/common/EmptyState';
import ErrorMessage from '../components/common/ErrorMessage';
import Loader from '../components/common/Loader';
import { getSmartSuggestions } from '../services/api';

const SEVERITY_META = {
  critical: {
    label: 'Critical',
    icon: AlertCircle,
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
    border: 'border-l-rose-500',
  },
  warning: {
    label: 'Warning',
    icon: AlertTriangle,
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    border: 'border-l-amber-500',
  },
  positive: {
    label: 'Positive',
    icon: CheckCircle2,
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    border: 'border-l-emerald-500',
  },
  info: {
    label: 'Insight',
    icon: Info,
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
    border: 'border-l-sky-500',
  },
};

const FIGURE_LABELS = {
  recordedTransactions: 'Recorded Transactions',
  activeMonth: 'Active Month',
  totalTransactions: 'Total Transactions',
  currentMonthTransactions: 'Current Month Entries',
  previousMonth: 'Previous Month',
  currentMonth: 'Current Month',
  monthIncome: 'Month Income',
  monthExpenses: 'Month Expenses',
  deficit: 'Deficit',
  increaseAmount: 'Increase',
  increasePercent: 'Increase %',
  shoppingSpent: 'Shopping Spend',
  totalMonthExpenses: 'Total Month Expenses',
  shareOfSpending: 'Share of Spending',
  previousNetSavings: 'Previous Net Savings',
  currentNetSavings: 'Current Net Savings',
  decrease: 'Decrease',
  budgetLimit: 'Budget Limit',
  spent: 'Spent',
  overBy: 'Exceeded By',
  remaining: 'Remaining',
  categorySpent: 'Category Spend',
  totalExpenses: 'Total Expenses',
  sharePercent: 'Share %',
  recurringItem: 'Recurring Entry',
  occurrences: 'Occurrences',
  averageCost: 'Average Charge',
  totalRecorded: 'Total Recorded',
  netSavings: 'Net Savings',
  savingsRate: 'Savings Rate',
};

export default function Suggestions() {
  const { refreshTick } = useOutletContext() || { refreshTick: 0 };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSuggestions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getSmartSuggestions();
      setData(res.data);
    } catch (err) {
      setError(err.message || 'Failed to compute smart savings suggestions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions, refreshTick]);

  if (loading && !data) {
    return <Loader fullHeight size="lg" label="Analyzing your local transaction history..." />;
  }

  const suggestions = data?.suggestions || [];
  const history = data?.historyStatus || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Smart Savings Suggestions
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Deterministic insights calculated directly from your SQLite transactions and budgets ({history.totalTransactions || 0} transaction(s), {history.monthsWithHistory || 0} active month(s)).
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          leftIcon={RefreshCw}
          onClick={loadSuggestions}
          loading={loading}
        >
          Refresh Insights
        </Button>
      </div>

      {error ? <ErrorMessage message={error} onRetry={loadSuggestions} /> : null}

      {suggestions.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <EmptyState
            icon={Lightbulb}
            title="No anomalies or alerts detected"
            description="Your spending, budgets, and savings trends do not show any unusual patterns right now."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {suggestions.map((item) => {
            const meta = SEVERITY_META[item.severity] || SEVERITY_META.info;
            const SeverityIcon = meta.icon;
            const figures = Object.entries(item.supportingFigures || {});

            return (
              <article
                key={item.id}
                className={`flex flex-col justify-between rounded-2xl border border-l-4 border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${meta.border}`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {item.category}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}
                    >
                      <SeverityIcon className="h-3.5 w-3.5" />
                      {meta.label}
                    </span>
                  </div>

                  <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.explanation}
                  </p>

                  {figures.length > 0 ? (
                    <dl className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
                      {figures.map(([key, val]) => (
                        <div key={key}>
                          <dt className="text-slate-500 dark:text-slate-400">
                            {FIGURE_LABELS[key] || key}
                          </dt>
                          <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            {val}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>

                <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-300">
                  <span className="font-semibold text-teal-700 dark:text-teal-400">
                    Recommended Action:{' '}
                  </span>
                  {item.recommendedAction}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
