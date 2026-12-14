import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar,
  ChevronRight,
  IndianRupee,
  PiggyBank,
  Plus,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Button from '../components/common/Button';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import Modal from '../components/common/Modal';
import SummaryCard from '../components/dashboard/SummaryCard';
import RemainingBudgetCard from '../components/dashboard/RemainingBudgetCard';
import IncomeExpenseChart from '../components/dashboard/IncomeExpenseChart';
import RecentTransactions from '../components/dashboard/RecentTransactions';
import SavingsOverview from '../components/dashboard/SavingsOverview';
import CategoryChart from '../components/analytics/CategoryChart';
import MonthlyChart from '../components/analytics/MonthlyChart';
import SavingsChart from '../components/analytics/SavingsChart';
import TransactionForm from '../components/transactions/TransactionForm';
import ExpenseScannerModal from '../components/transactions/ExpenseScannerModal';
import { useAuth } from '../context/AuthContext';
import {
  createCategory,
  createTransaction,
  getAiAdvisorOverview,
  getCategories,
  getDashboardSummary,
  updateMonthlyBudget,
} from '../services/api';
import { budgetRupeesToPaise, formatINR, paiseToInputValue } from '../utils/currency';
import { DATE_FILTER_PRESETS, formatDate, getGreeting } from '../utils/date';

function getYearMonthOffset(offsetMonths = 0) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function Dashboard() {
  const { user } = useAuth();
  const { theme, refreshTick } = useOutletContext() || { theme: 'light', refreshTick: 0 };

  const [preset, setPreset] = useState('this_month');
  const [budgetMonth, setBudgetMonth] = useState(() => getYearMonthOffset(0));
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [appliedCustom, setAppliedCustom] = useState({ startDate: '', endDate: '' });

  const [dashboard, setDashboard] = useState(null);
  const [aiPulse, setAiPulse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [txModalType, setTxModalType] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [categories, setCategories] = useState([]);

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [budgetError, setBudgetError] = useState('');

  const loadDashboard = useCallback(async () => {
    if (preset === 'custom' && (!appliedCustom.startDate || !appliedCustom.endDate)) {
      return;
    }

    setLoading(true);
    setError('');
    try {
      const params = { preset, month: budgetMonth };
      if (preset === 'custom') {
        params.startDate = appliedCustom.startDate;
        params.endDate = appliedCustom.endDate;
      }
      const [res, aiRes] = await Promise.all([
        getDashboardSummary(params),
        getAiAdvisorOverview({ ...params, includeLlm: 'false' }).catch(() => null),
      ]);
      setDashboard(res.data);
      setAiPulse(aiRes?.data || null);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [preset, budgetMonth, appliedCustom]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshTick]);

  const openScannerModal = async () => {
    setScannerOpen(true);
    try {
      const res = await getCategories();
      setCategories(res.data || []);
    } catch {
      setCategories([]);
    }
  };

  const openTransactionModal = async (type) => {
    setTxModalType(type);
    try {
      const res = await getCategories();
      setCategories(res.data || []);
    } catch {
      setCategories([]);
    }
  };

  const handleCreateCustomCategory = async (payload) => {
    const res = await createCategory(payload);
    const updated = await getCategories();
    setCategories(updated.data || []);
    return res.data;
  };

  const handleSaveTransaction = async (payload) => {
    await createTransaction(payload);
    setTxModalType(null);
    await loadDashboard();
  };

  const openBudgetModal = () => {
    const currentLimit = dashboard?.remainingBudget?.totalBudget || 0;
    setBudgetInput(currentLimit > 0 ? paiseToInputValue(currentLimit) : '');
    setBudgetError('');
    setBudgetModalOpen(true);
  };

  const handleSaveBudget = async (event) => {
    event.preventDefault();
    setBudgetError('');

    const limitPaise = budgetRupeesToPaise(budgetInput === '' ? '0' : budgetInput);
    if (limitPaise === null) {
      setBudgetError('Please enter a valid non-negative INR amount.');
      return;
    }

    setBudgetSaving(true);
    try {
      await updateMonthlyBudget({
        month: budgetMonth,
        limitPaise,
      });
      setBudgetModalOpen(false);
      await loadDashboard();
    } catch (err) {
      setBudgetError(err.message || 'Could not update monthly budget.');
    } finally {
      setBudgetSaving(false);
    }
  };

  const handlePresetClick = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'this_month' || nextPreset === 'today' || nextPreset === 'this_week') {
      setBudgetMonth(getYearMonthOffset(0));
    } else if (nextPreset === 'previous_month') {
      setBudgetMonth(getYearMonthOffset(-1));
    }
    if (nextPreset !== 'custom') {
      setError('');
    }
  };

  const handleApplyCustomDates = (event) => {
    event.preventDefault();
    if (!customStart || !customEnd) {
      setError('Please select both start and end dates for the custom range.');
      return;
    }
    if (customStart > customEnd) {
      setError('Start date cannot be after end date.');
      return;
    }
    setBudgetMonth(customEnd.slice(0, 7));
    setAppliedCustom({ startDate: customStart, endDate: customEnd });
  };

  if (loading && !dashboard) {
    return <Loader fullHeight size="lg" label="Loading financial dashboard..." />;
  }

  const summary = dashboard?.summary || {
    totalIncomePaise: 0,
    totalExpensesPaise: 0,
    netSavingsPaise: 0,
    savingsRate: 0,
    expenseRate: 0,
    transactionCount: 0,
    monthlyExpensesPaise: 0,
    monthlyIncomePaise: 0,
    monthlyNetSavingsPaise: 0,
    monthlyBudgetLimitPaise: 0,
    remainingBudgetPaise: 0,
    budgetUsagePercentage: 0,
    isBudgetExceeded: false,
    exceededAmountPaise: 0,
    hasBudgetConfigured: false,
    currentMonth: budgetMonth,
  };

  const remainingBudgetData = dashboard?.remainingBudget || {
    month: budgetMonth,
    totalBudget: summary.monthlyBudgetLimitPaise,
    totalExpenses: summary.monthlyExpensesPaise,
    remainingBudget: summary.remainingBudgetPaise,
    budgetUsagePercentage: summary.budgetUsagePercentage || 0,
    isBudgetExceeded: Boolean(summary.isBudgetExceeded),
    exceededAmount: summary.exceededAmountPaise || 0,
    hasBudgetConfigured: Boolean(summary.hasBudgetConfigured),
  };

  const monthlySeries = dashboard?.charts?.monthlySeries || [];
  const expenseByCategory = dashboard?.charts?.expenseByCategory || [];
  const topExpenseCategories = dashboard?.topExpenseCategories || [];
  const recentTransactions = dashboard?.recentTransactions || [];
  const savingsGoals = dashboard?.savingsGoals || [];
  const currentMonthOverview = dashboard?.currentMonthOverview || {};
  const activeRange = dashboard?.dateRange;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {getGreeting()}, {user?.name || 'there'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {activeRange?.startDate && activeRange?.endDate
              ? `Showing records from ${formatDate(activeRange.startDate)} to ${formatDate(
                  activeRange.endDate
                )}`
              : 'Showing all recorded transactions across your local SQLite ledger'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            variant="outline"
            leftIcon={SlidersHorizontal}
            onClick={openBudgetModal}
          >
            Set Budget
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={ScanLine}
            onClick={openScannerModal}
          >
            Scan Receipt
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={Plus}
            onClick={() => openTransactionModal('income')}
          >
            Add Income
          </Button>
          <Button
            size="sm"
            leftIcon={Plus}
            onClick={() => openTransactionModal('expense')}
          >
            Add Expense
          </Button>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
            Date Filter:
          </span>
          {DATE_FILTER_PRESETS.map((item) => {
            const active = preset === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => handlePresetClick(item.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-teal-600 text-white shadow-2xs dark:bg-teal-500 dark:text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {preset === 'custom' ? (
          <form
            onSubmit={handleApplyCustomDates}
            className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3 dark:border-slate-800"
          >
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
            <Button type="submit" size="md">
              Apply Range
            </Button>
          </form>
        ) : null}
      </section>

      {error ? <ErrorMessage message={error} onRetry={loadDashboard} /> : null}

      <section
        aria-label="Financial Summary Cards"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        <SummaryCard
          title="Total Income"
          value={formatINR(summary.totalIncomePaise)}
          subtitle="filtered period"
          icon={ArrowDownCircle}
          tone="emerald"
        />
        <SummaryCard
          title="Total Expenses"
          value={formatINR(summary.totalExpensesPaise)}
          subtitle={`${summary.expenseRate}% of income`}
          icon={ArrowUpCircle}
          tone="rose"
        />
        <SummaryCard
          title="Net Savings"
          value={formatINR(summary.netSavingsPaise)}
          trend={`${summary.savingsRate}%`}
          trendPositive={summary.netSavingsPaise >= 0}
          subtitle="income minus expenses"
          icon={IndianRupee}
          tone="teal"
        />
        <SummaryCard
          title="Savings Percentage"
          value={`${summary.savingsRate}%`}
          trendPositive={summary.savingsRate >= 0}
          subtitle={`Expense rate: ${summary.expenseRate}%`}
          icon={TrendingUp}
          tone="indigo"
        />
        <SummaryCard
          title="Monthly Expenses"
          value={formatINR(remainingBudgetData.totalExpenses)}
          subtitle={`Month ${remainingBudgetData.month}`}
          icon={Wallet}
          tone="rose"
        />
        <SummaryCard
          title="Remaining Budget"
          value={
            remainingBudgetData.hasBudgetConfigured
              ? remainingBudgetData.isBudgetExceeded
                ? `Over ${formatINR(remainingBudgetData.exceededAmount)}`
                : formatINR(remainingBudgetData.remainingBudget)
              : 'Not configured'
          }
          trend={
            remainingBudgetData.hasBudgetConfigured
              ? `${remainingBudgetData.budgetUsagePercentage}% used`
              : null
          }
          trendPositive={!remainingBudgetData.isBudgetExceeded}
          subtitle={
            remainingBudgetData.hasBudgetConfigured
              ? `Budget ${formatINR(remainingBudgetData.totalBudget)}`
              : 'Click Set Budget above'
          }
          icon={PiggyBank}
          tone="teal"
        />
      </section>

      <RemainingBudgetCard
        budgetData={remainingBudgetData}
        selectedMonth={budgetMonth}
        onMonthChange={(nextMonth) => {
          if (nextMonth) {
            setBudgetMonth(nextMonth);
          }
        }}
        onConfigureBudget={openBudgetModal}
      />

      {aiPulse ? (
        <section className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50/70 via-white to-white p-5 shadow-xs dark:border-teal-900/60 dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-600/10 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:bg-teal-400/15 dark:text-teal-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Financial Pulse
                </span>
                {aiPulse.alerts?.unreadCount > 0 ? (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    {aiPulse.alerts.unreadCount} unread alert(s)
                  </span>
                ) : null}
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {aiPulse.executiveSummary?.headline}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {aiPulse.executiveSummary?.summary}
                {aiPulse.predictions?.endOfMonthForecast?.hasSufficientData
                  ? ` Estimated month-end expenses: ${formatINR(
                      aiPulse.predictions.endOfMonthForecast.predictedTotalPaise
                    )} (estimate).`
                  : ''}
              </p>
            </div>

            <Link
              to="/ai-advisor"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
            >
              Open AI Advisor
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <IncomeExpenseChart data={monthlySeries} theme={theme} />
        <CategoryChart data={expenseByCategory} />
        <SavingsChart data={monthlySeries} theme={theme} />
        <MonthlyChart data={monthlySeries} theme={theme} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentTransactions transactions={recentTransactions} />
        </div>
        <div className="lg:col-span-1">
          <SavingsOverview summary={summary} goals={savingsGoals} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Top Expense Categories
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Highest spending areas in selected range
          </p>
          {topExpenseCategories.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              No expense records in this date range.
            </p>
          ) : (
            <div className="mt-4 space-y-3.5">
              {topExpenseCategories.map((cat) => (
                <div key={cat.categoryId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {cat.categoryName}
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

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Monthly Financial Summary
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Calculated ratios for selected period
          </p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Transactions</dt>
              <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {summary.transactionCount}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Total Income</dt>
              <dd className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                {formatINR(summary.totalIncomePaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Total Expenses</dt>
              <dd className="font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                {formatINR(summary.totalExpensesPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <dt className="font-medium text-slate-700 dark:text-slate-200">Net Savings</dt>
              <dd className="font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatINR(summary.netSavingsPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Savings / Expense Rate</dt>
              <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {summary.savingsRate}% / {summary.expenseRate}%
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Selected Month Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Calendar month {currentMonthOverview.month || budgetMonth}
          </p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Month Income</dt>
              <dd className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                {formatINR(currentMonthOverview.incomePaise || 0)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Month Expenses</dt>
              <dd className="font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                {formatINR(currentMonthOverview.expensesPaise || 0)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Monthly Budget</dt>
              <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {currentMonthOverview.hasBudgetConfigured
                  ? formatINR(currentMonthOverview.budgetLimitPaise)
                  : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <dt className="font-medium text-slate-700 dark:text-slate-200">
                {currentMonthOverview.isBudgetExceeded ? 'Exceeded By' : 'Remaining'}
              </dt>
              <dd
                className={`font-bold tabular-nums ${
                  currentMonthOverview.isBudgetExceeded
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-teal-600 dark:text-teal-400'
                }`}
              >
                {currentMonthOverview.hasBudgetConfigured
                  ? currentMonthOverview.isBudgetExceeded
                    ? formatINR(currentMonthOverview.exceededAmountPaise)
                    : formatINR(currentMonthOverview.remainingBudgetPaise)
                  : '—'}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <Modal
        isOpen={Boolean(txModalType)}
        onClose={() => setTxModalType(null)}
        title={txModalType === 'income' ? 'Add Income' : 'Add Expense'}
      >
        {txModalType ? (
          <TransactionForm
            defaultType={txModalType}
            categories={categories}
            onCreateCategory={handleCreateCustomCategory}
            onSubmit={handleSaveTransaction}
            onCancel={() => setTxModalType(null)}
          />
        ) : null}
      </Modal>

      <Modal
        isOpen={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        title="Monthly Budget Limit"
        description={`Set your spending target for ${budgetMonth} in INR (₹).`}
        size="sm"
      >
        <form onSubmit={handleSaveBudget} className="space-y-4">
          {budgetError ? <ErrorMessage message={budgetError} /> : null}
          <Input
            label="Monthly Budget (₹)"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 10000"
            value={budgetInput}
            onChange={(e) => setBudgetInput(e.target.value)}
            helperText="Enter 0 to clear the monthly budget limit."
          />
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setBudgetModalOpen(false)}
              disabled={budgetSaving}
            >
              Cancel
            </Button>
            <Button type="submit" loading={budgetSaving}>
              Save Budget
            </Button>
          </div>
        </form>
      </Modal>

      <ExpenseScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        categories={categories}
        onSaved={() => {
          loadDashboard();
        }}
      />
    </div>
  );
}
