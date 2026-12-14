import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar,
  ChevronRight,
  IndianRupee,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import Button from '../components/common/Button';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import SummaryCard from '../components/dashboard/SummaryCard';
import IncomeExpenseChart from '../components/dashboard/IncomeExpenseChart';
import CategoryChart from '../components/analytics/CategoryChart';
import MonthlyChart from '../components/analytics/MonthlyChart';
import PredictionChart from '../components/analytics/PredictionChart';
import SavingsChart from '../components/analytics/SavingsChart';
import {
  getAiAdvisorOverview,
  getCategoryAnalytics,
  getMonthlyAnalytics,
} from '../services/api';
import { formatINR } from '../utils/currency';
import { DATE_FILTER_PRESETS } from '../utils/date';

function getCurrentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function Analytics() {
  const { theme, refreshTick } = useOutletContext() || { theme: 'light', refreshTick: 0 };

  const [filterMode, setFilterMode] = useState('preset'); // 'preset' | 'month' | 'year'
  const [preset, setPreset] = useState('this_month');
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthValue());
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [appliedCustom, setAppliedCustom] = useState({ startDate: '', endDate: '' });

  const [monthlyData, setMonthlyData] = useState(null);
  const [categoryData, setCategoryData] = useState(null);
  const [advisorData, setAdvisorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    if (
      filterMode === 'preset' &&
      preset === 'custom' &&
      (!appliedCustom.startDate || !appliedCustom.endDate)
    ) {
      return;
    }

    setLoading(true);
    setError('');
    try {
      const params = {};
      if (filterMode === 'month') {
        params.month = selectedMonth;
      } else if (filterMode === 'year') {
        params.year = selectedYear;
      } else {
        params.preset = preset;
        if (preset === 'custom') {
          params.startDate = appliedCustom.startDate;
          params.endDate = appliedCustom.endDate;
        }
      }

      const [monthlyRes, categoryRes, advisorRes] = await Promise.all([
        getMonthlyAnalytics(params),
        getCategoryAnalytics(params),
        getAiAdvisorOverview({ ...params, includeLlm: 'false' }).catch(() => null),
      ]);

      setMonthlyData(monthlyRes.data);
      setCategoryData(categoryRes.data);
      setAdvisorData(advisorRes?.data || null);
    } catch (err) {
      setError(err.message || 'Failed to load financial analytics.');
    } finally {
      setLoading(false);
    }
  }, [filterMode, preset, selectedMonth, selectedYear, appliedCustom]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, refreshTick]);

  const handleApplyCustom = (event) => {
    event.preventDefault();
    if (!customStart || !customEnd) {
      setError('Select both start and end dates for the custom range.');
      return;
    }
    if (customStart > customEnd) {
      setError('Start date cannot be after end date.');
      return;
    }
    setAppliedCustom({ startDate: customStart, endDate: customEnd });
  };

  if (loading && !monthlyData) {
    return <Loader fullHeight size="lg" label="Computing analytics from SQLite..." />;
  }

  const summary = monthlyData?.summary || {
    totalIncomePaise: 0,
    totalExpensesPaise: 0,
    netSavingsPaise: 0,
    savingsRate: 0,
    expenseRate: 0,
    transactionCount: 0,
  };
  const availableYears = monthlyData?.availableYears || [new Date().getFullYear()];
  const monthlySeries = monthlyData?.monthlySeries || [];
  const mom = monthlyData?.monthOverMonth || {};
  const annual = monthlyData?.annualOverview || {};
  const categories = categoryData?.categories || [];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Financial Analytics
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Analyze income, expenses, category share, month-over-month deltas, and annual totals.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'preset', label: 'Period / Range' },
              { id: 'month', label: 'By Month' },
              { id: 'year', label: 'By Year (Annual)' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filterMode === tab.id
                    ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {filterMode === 'month' ? (
            <div className="flex flex-wrap items-center gap-3">
              <Input
                label="Select Month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                containerClassName="w-56"
              />
            </div>
          ) : filterMode === 'year' ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-48 space-y-1.5">
                <label
                  htmlFor="analytics-year"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Select Year
                </label>
                <select
                  id="analytics-year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Calendar className="h-3.5 w-3.5" />
                  Range:
                </span>
                {DATE_FILTER_PRESETS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setPreset(item.value)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      preset === item.value
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {preset === 'custom' ? (
                <form onSubmit={handleApplyCustom} className="flex flex-wrap items-end gap-3">
                  <Input
                    label="Start Date"
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                  <Input
                    label="End Date"
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                  <Button type="submit">Apply Range</Button>
                </form>
              ) : null}
            </div>
          )}
        </div>
      </section>

      {error ? <ErrorMessage message={error} onRetry={loadAnalytics} /> : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Period Income"
          value={formatINR(summary.totalIncomePaise)}
          subtitle={`${summary.transactionCount} total entries`}
          icon={ArrowDownCircle}
          tone="emerald"
        />
        <SummaryCard
          title="Period Expenses"
          value={formatINR(summary.totalExpensesPaise)}
          subtitle={`Expense rate: ${summary.expenseRate}%`}
          icon={ArrowUpCircle}
          tone="rose"
        />
        <SummaryCard
          title="Net Savings"
          value={formatINR(summary.netSavingsPaise)}
          trend={`${summary.savingsRate}%`}
          trendPositive={summary.netSavingsPaise >= 0}
          subtitle="savings rate"
          icon={IndianRupee}
          tone="teal"
        />
        <SummaryCard
          title="Highest Expense Category"
          value={categoryData?.highestCategory?.categoryName || 'None'}
          subtitle={
            categoryData?.highestCategory
              ? `${formatINR(categoryData.highestCategory.totalPaise)} (${
                  categoryData.highestCategory.percentage
                }%)`
              : 'No expenses in range'
          }
          icon={TrendingUp}
          tone="indigo"
        />
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <IncomeExpenseChart data={monthlySeries} theme={theme} />
        <CategoryChart data={categories} />
        <SavingsChart data={monthlySeries} theme={theme} />
        <MonthlyChart data={monthlySeries} theme={theme} />
      </div>

      {advisorData ? (
        <div className="space-y-6">
          <PredictionChart predictions={advisorData.predictions} theme={theme} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Budget Utilisation ({advisorData.analysis?.remainingBudget?.month})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Current month budget usage across limits
              </p>
              {(advisorData.analysis?.budgetUtilisation || []).length === 0 ? (
                <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                  No budgets configured for this month.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {advisorData.analysis.budgetUtilisation.slice(0, 5).map((b) => (
                    <div key={b.id} className="space-y-1 text-xs">
                      <div className="flex justify-between font-medium">
                        <span className="text-slate-700 dark:text-slate-200">{b.categoryName}</span>
                        <span className="tabular-nums text-slate-900 dark:text-slate-100">
                          {b.percentageUsed}% ({formatINR(b.spentPaise)} / {formatINR(b.limitPaise)})
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            b.alertLevel === 'exceeded'
                              ? 'bg-rose-600'
                              : b.percentageUsed >= 75
                              ? 'bg-amber-500'
                              : 'bg-teal-600'
                          }`}
                          style={{ width: `${Math.min(100, b.percentageUsed)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Savings Goal Progress
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Allocated progress & estimated timelines
              </p>
              {(advisorData.analysis?.goalIntelligence || []).length === 0 ? (
                <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                  No savings goals created yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {advisorData.analysis.goalIntelligence.slice(0, 4).map((g) => (
                    <div key={g.id} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                          <Target className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                          {g.name}
                        </span>
                        <span className="font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                          {g.progressPct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-teal-600 dark:bg-teal-400"
                          style={{ width: `${Math.min(100, g.progressPct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col justify-between rounded-2xl border border-teal-200 bg-teal-50/40 p-5 shadow-xs dark:border-teal-900/60 dark:bg-teal-950/20">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300">
                  <Sparkles className="h-4 w-4" />
                  AI-Generated Insights
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {advisorData.executiveSummary?.headline}
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {(advisorData.analysis?.recommendations || []).slice(0, 3).map((rec) => (
                    <li key={rec.id}>• {rec.title}</li>
                  ))}
                </ul>
              </div>
              <div className="mt-4">
                <Link
                  to="/ai-advisor"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400"
                >
                  Explore full AI Financial Advisor
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Month-to-Month Comparison
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mom.currentMonth || 'Current'} vs {mom.previousMonth || 'Previous'}
          </p>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/50">
              <dt className="text-slate-600 dark:text-slate-300">Income Change</dt>
              <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {mom.incomeDeltaPaise >= 0 ? '+' : ''}
                {formatINR(mom.incomeDeltaPaise || 0)}{' '}
                {mom.incomeDeltaPct !== null && mom.incomeDeltaPct !== undefined
                  ? `(${mom.incomeDeltaPct > 0 ? '+' : ''}${mom.incomeDeltaPct}%)`
                  : ''}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/50">
              <dt className="text-slate-600 dark:text-slate-300">Expense Change</dt>
              <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {mom.expenseDeltaPaise >= 0 ? '+' : ''}
                {formatINR(mom.expenseDeltaPaise || 0)}{' '}
                {mom.expenseDeltaPct !== null && mom.expenseDeltaPct !== undefined
                  ? `(${mom.expenseDeltaPct > 0 ? '+' : ''}${mom.expenseDeltaPct}%)`
                  : ''}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/50">
              <dt className="text-slate-600 dark:text-slate-300">Net Savings Change</dt>
              <dd
                className={`font-bold tabular-nums ${
                  (mom.savingsDeltaPaise || 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {mom.savingsDeltaPaise >= 0 ? '+' : ''}
                {formatINR(mom.savingsDeltaPaise || 0)}
              </dd>
            </div>
          </dl>

          {!mom.hasPreviousData ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              No transactions recorded in {mom.previousMonth}; deltas reflect current month activity only.
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Highest Spending Categories
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Category totals and share of total expenses
          </p>

          {categories.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              No expenses recorded in this period.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {categories.slice(0, 6).map((cat) => (
                <div key={cat.categoryId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {cat.categoryName} ({cat.count} tx)
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatINR(cat.totalPaise)} ({cat.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, cat.percentage)}%`,
                        backgroundColor: cat.color || '#0d9488',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Annual Financial Overview ({annual.year})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Calendar year totals across all 12 months
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-xs tabular-nums">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              Income: {formatINR(annual.totalIncomePaise || 0)}
            </span>
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              Expenses: {formatINR(annual.totalExpensesPaise || 0)}
            </span>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              Net: {formatINR(annual.netSavingsPaise || 0)} ({annual.savingsRate || 0}%)
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-4">Month</th>
                <th className="px-4 py-2.5 text-right">Income</th>
                <th className="px-4 py-2.5 text-right">Expenses</th>
                <th className="px-4 py-2.5 text-right">Net Savings</th>
                <th className="py-2.5 pl-4 text-right">Savings Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {(annual.months || []).map((row) => (
                <tr key={row.month} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                    {row.label} ({row.month})
                  </td>
                  <td className="px-4 py-2.5 text-right text-emerald-600 dark:text-emerald-400">
                    {formatINR(row.incomePaise)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-rose-600 dark:text-rose-400">
                    {formatINR(row.expensesPaise)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                    {formatINR(row.netSavingsPaise)}
                  </td>
                  <td className="py-2.5 pl-4 text-right text-slate-600 dark:text-slate-300">
                    {row.savingsRate}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
