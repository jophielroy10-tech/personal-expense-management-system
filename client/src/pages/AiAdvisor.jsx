import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  IndianRupee,
  Info,
  PiggyBank,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import AiChatPanel from '../components/ai/AiChatPanel';
import PredictionChart from '../components/analytics/PredictionChart';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import EmptyState from '../components/common/EmptyState';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import SummaryCard from '../components/dashboard/SummaryCard';
import {
  applyAiBudgetRecommendation,
  dismissAiAlert,
  getAiAdvisorOverview,
  getAiStatus,
  markAiAlertRead,
  markAllAiAlertsRead,
} from '../services/api';
import { formatINR } from '../utils/currency';
import { DATE_FILTER_PRESETS } from '../utils/date';

const ADVISOR_TABS = [
  { id: 'overview', label: 'Advisor & Insights' },
  { id: 'predictions', label: 'Expense Predictions' },
  { id: 'budgets_goals', label: 'Budgets & Goals AI' },
  { id: 'chat', label: 'AI Chat Assistant' },
  { id: 'alerts', label: 'Smart Alerts' },
];

const PRIORITY_BADGE = {
  high: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  medium: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  low: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
};

const SEVERITY_STYLE = {
  critical: {
    border: 'border-l-rose-500',
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
    icon: AlertCircle,
  },
  warning: {
    border: 'border-l-amber-500',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    icon: AlertTriangle,
  },
  info: {
    border: 'border-l-sky-500',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
    icon: Info,
  },
  positive: {
    border: 'border-l-emerald-500',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    icon: CheckCircle2,
  },
};

export default function AiAdvisor() {
  const { theme, refreshTick } = useOutletContext() || { theme: 'light', refreshTick: 0 };

  const [activeTab, setActiveTab] = useState('overview');
  const [preset, setPreset] = useState('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [appliedCustom, setAppliedCustom] = useState({ startDate: '', endDate: '' });

  const [advisorData, setAdvisorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const [connectivityMsg, setConnectivityMsg] = useState('');
  const [checkingConn, setCheckingConn] = useState(false);

  const [pendingBudgetApproval, setPendingBudgetApproval] = useState(null);
  const [applyingBudget, setApplyingBudget] = useState(false);

  const loadAdvisor = useCallback(async () => {
    if (preset === 'custom' && (!appliedCustom.startDate || !appliedCustom.endDate)) {
      return;
    }

    setLoading(true);
    setError('');
    try {
      const params = { preset };
      if (preset === 'custom') {
        params.startDate = appliedCustom.startDate;
        params.endDate = appliedCustom.endDate;
      }
      const res = await getAiAdvisorOverview(params);
      setAdvisorData(res.data);
    } catch (err) {
      setError(err.message || 'Failed to load AI Financial Advisor.');
    } finally {
      setLoading(false);
    }
  }, [preset, appliedCustom]);

  useEffect(() => {
    loadAdvisor();
  }, [loadAdvisor, refreshTick]);

  const handleApplyCustomDates = (event) => {
    event.preventDefault();
    if (!customStart || !customEnd) {
      setError('Select both start and end dates for custom analysis.');
      return;
    }
    if (customStart > customEnd) {
      setError('Start date cannot be after end date.');
      return;
    }
    setAppliedCustom({ startDate: customStart, endDate: customEnd });
  };

  const handleTestConnectivity = async () => {
    setCheckingConn(true);
    setConnectivityMsg('');
    try {
      const res = await getAiStatus(true);
      setConnectivityMsg(res.data?.message || 'Status checked.');
    } catch (err) {
      setConnectivityMsg(err.message || 'Unable to check AI connectivity.');
    } finally {
      setCheckingConn(false);
    }
  };

  const handleConfirmApplyBudget = async () => {
    if (!pendingBudgetApproval) return;
    setApplyingBudget(true);
    setError('');
    setStatusMessage('');
    try {
      const res = await applyAiBudgetRecommendation({
        categoryId: pendingBudgetApproval.categoryId,
        month: pendingBudgetApproval.month,
        limitPaise: pendingBudgetApproval.recommendedLimitPaise,
        confirmed: true,
      });
      setStatusMessage(res.message || 'Approved budget recommendation applied.');
      setPendingBudgetApproval(null);
      await loadAdvisor();
    } catch (err) {
      setError(err.message || 'Failed to apply budget recommendation.');
      setPendingBudgetApproval(null);
    } finally {
      setApplyingBudget(false);
    }
  };

  const handleMarkAlertRead = async (id) => {
    await markAiAlertRead(id);
    await loadAdvisor();
  };

  const handleDismissAlert = async (id) => {
    await dismissAiAlert(id);
    await loadAdvisor();
  };

  const handleMarkAllRead = async () => {
    await markAllAiAlertsRead();
    await loadAdvisor();
  };

  if (loading && !advisorData) {
    return <Loader fullHeight size="lg" label="Running financial intelligence analysis..." />;
  }

  const exec = advisorData?.executiveSummary || {};
  const analysis = advisorData?.analysis || {};
  const predictions = advisorData?.predictions || {};
  const budgetAdvice = advisorData?.budgetAdvice || {};
  const alertsData = advisorData?.alerts || { unreadCount: 0, alerts: [] };
  const totals = analysis.totals || {};
  const remainingBudget = analysis.remainingBudget || {};

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                <Sparkles className="h-3.5 w-3.5" />
                AI Financial Intelligence
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                {exec.providerMode === 'local-fallback'
                  ? 'Local Analytical Engine'
                  : `${exec.providerMode || 'AI'} (${exec.model || 'active'})`}
              </span>
              {analysis.scope?.label ? (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Date range: {analysis.scope.label}
                </span>
              ) : null}
            </div>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              AI Financial Advisor & Smart Analytics
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleTestConnectivity}
              loading={checkingConn}
            >
              Check AI Provider
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={RefreshCw}
              onClick={loadAdvisor}
              loading={loading}
            >
              Refresh Analysis
            </Button>
          </div>
        </div>

        {connectivityMsg ? (
          <p className="mt-3 text-xs font-medium text-teal-700 dark:text-teal-300">
            {connectivityMsg}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
            Analysis Scope:
          </span>
          {DATE_FILTER_PRESETS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setPreset(item.value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === item.value
                  ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === 'custom' ? (
          <form onSubmit={handleApplyCustomDates} className="mt-3 flex flex-wrap items-end gap-3">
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

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          {ADVISOR_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'alerts' && alertsData.unreadCount > 0 ? (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.2 text-[10px] text-white">
                  {alertsData.unreadCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </section>

      {error ? <ErrorMessage message={error} onRetry={loadAdvisor} /> : null}
      {statusMessage ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMessage}
        </div>
      ) : null}

      {activeTab === 'overview' ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/80 to-white p-6 shadow-xs dark:border-teal-900/60 dark:from-teal-950/30 dark:to-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950">
                <Bot className="h-5 w-5" />
              </div>
              <div className="space-y-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {exec.headline}
                </h3>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {exec.summary}
                </p>
                {Array.isArray(exec.highlights) && exec.highlights.length > 0 ? (
                  <ul className="mt-2 grid grid-cols-1 gap-2 pt-1 text-xs text-slate-600 md:grid-cols-2 dark:text-slate-300">
                    {exec.highlights.map((h, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              title="Period Income"
              value={formatINR(totals.periodIncomePaise || 0)}
              subtitle={`${totals.allTimeTransactions || 0} all-time entries`}
              icon={IndianRupee}
              tone="emerald"
            />
            <SummaryCard
              title="Daily Avg Spending"
              value={formatINR(totals.dailyAverageSpendingPaise || 0)}
              subtitle={`Across ${analysis.scope?.elapsedDays || 1} day(s)`}
              icon={TrendingUp}
              tone="rose"
            />
            <SummaryCard
              title="Remaining Budget"
              value={
                remainingBudget.hasBudgetConfigured
                  ? remainingBudget.isBudgetExceeded
                    ? `Over ${formatINR(remainingBudget.exceededAmount)}`
                    : formatINR(remainingBudget.remainingBudget)
                  : 'Not set'
              }
              subtitle={
                remainingBudget.hasBudgetConfigured
                  ? `${remainingBudget.budgetUsagePercentage}% used in ${remainingBudget.month}`
                  : 'Configure in Budgets'
              }
              icon={PiggyBank}
              tone="teal"
            />
            <SummaryCard
              title="Period Net Savings"
              value={formatINR(totals.periodNetSavingsPaise || 0)}
              trend={`${totals.periodSavingsRate || 0}%`}
              trendPositive={(totals.periodNetSavingsPaise || 0) >= 0}
              subtitle="savings rate"
              icon={Wallet}
              tone="indigo"
            />
          </section>

          <section className="space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Actionable AI Recommendations
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Personalized actions grounded in your recorded income, expenses, budgets, and goals
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(analysis.recommendations || []).map((rec) => (
                <article
                  key={rec.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {rec.category}
                      </span>
                      <div className="flex items-center gap-2">
                        {rec.isEstimate ? (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            Estimate
                          </span>
                        ) : null}
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                            PRIORITY_BADGE[rec.priority] || PRIORITY_BADGE.medium
                          }`}
                        >
                          {rec.priority} priority
                        </span>
                      </div>
                    </div>

                    <h4 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                      {rec.title}
                    </h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      {rec.explanation}
                    </p>

                    {rec.expectedSavingsPaise ? (
                      <p className="mt-2 text-xs font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                        Estimated Potential Impact: {formatINR(rec.expectedSavingsPaise)}
                      </p>
                    ) : null}

                    {rec.supportingFigures && Object.keys(rec.supportingFigures).length > 0 ? (
                      <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
                        {Object.entries(rec.supportingFigures).map(([k, v]) => (
                          <div key={k}>
                            <dt className="capitalize text-slate-500 dark:text-slate-400">
                              {k.replace(/([A-Z])/g, ' $1').trim()}
                            </dt>
                            <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                              {v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>

                  <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-300">
                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                      Practical Action:{' '}
                    </span>
                    {rec.practicalAction}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Smart Spending Analysis
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Patterns automatically detected across categories, repeated small expenses, and recurring commitments
              </p>
            </div>

            {(analysis.spendingPatterns || []).length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <EmptyState
                  title="No spending patterns detected yet"
                  description="Record transactions to uncover category concentrations, spikes, and small-habit trends."
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {analysis.spendingPatterns.map((pattern) => {
                  const meta = SEVERITY_STYLE[pattern.severity] || SEVERITY_STYLE.info;
                  const PatternIcon = meta.icon;
                  return (
                    <article
                      key={pattern.id}
                      className={`rounded-2xl border border-l-4 border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${meta.border}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {pattern.category}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}
                        >
                          <PatternIcon className="h-3 w-3" />
                          {pattern.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h4 className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {pattern.title}
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {pattern.whyItMatters}
                      </p>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === 'predictions' ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs font-medium text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300">
            {predictions.disclaimer ||
              'Predictions are statistical estimates from historical records, not guaranteed outcomes.'}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  End-of-Month Expense Estimate ({predictions.endOfMonthForecast?.month})
                </h3>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  Estimate
                </span>
              </div>

              {!predictions.endOfMonthForecast?.hasSufficientData ? (
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                  {predictions.endOfMonthForecast?.reason}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatINR(predictions.endOfMonthForecast.predictedTotalPaise)}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    Expected range:{' '}
                    {formatINR(predictions.endOfMonthForecast.lowEstimatePaise)} –{' '}
                    {formatINR(predictions.endOfMonthForecast.highEstimatePaise)} • Daily run rate:{' '}
                    {formatINR(predictions.endOfMonthForecast.dailyRunRatePaise)}/day
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {predictions.endOfMonthForecast.reason}
                  </p>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Next-Month Estimate ({predictions.nextMonthForecast?.month})
                </h3>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  Estimate
                </span>
              </div>

              {!predictions.nextMonthForecast?.hasSufficientData ? (
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                  {predictions.nextMonthForecast?.reason}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatINR(predictions.nextMonthForecast.predictedExpensesPaise)}
                  </p>
                  {predictions.nextMonthForecast.estimatedPotentialSavingsPaise !== null ? (
                    <p className="text-xs font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                      Estimated Potential Savings:{' '}
                      {formatINR(predictions.nextMonthForecast.estimatedPotentialSavingsPaise)} (vs
                      avg income {formatINR(predictions.nextMonthForecast.estimatedIncomePaise)})
                    </p>
                  ) : null}
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {predictions.nextMonthForecast.reason}
                  </p>
                </div>
              )}
            </section>
          </div>

          <PredictionChart predictions={predictions} theme={theme} />

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Category-Wise Spending Predictions & Overrun Risk
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Estimated category totals compared against configured monthly budgets
            </p>

            {(predictions.categoryPredictions || []).length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Insufficient category history to forecast category spending yet.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2.5 pr-4">Category</th>
                      <th className="px-4 py-2.5 text-right">Spent ({predictions.activeMonth})</th>
                      <th className="px-4 py-2.5 text-right">Est. Month-End</th>
                      <th className="px-4 py-2.5 text-right">Est. Next Month</th>
                      <th className="py-2.5 pl-4 text-right">Budget Risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                    {predictions.categoryPredictions.map((cat) => (
                      <tr key={cat.categoryId}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                          {cat.categoryName}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                          {formatINR(cat.currentSpentPaise)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(cat.predictedEndOfMonthPaise)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-indigo-600 dark:text-indigo-400">
                          {formatINR(cat.predictedNextMonthPaise)}
                        </td>
                        <td className="py-2.5 pl-4 text-right">
                          {cat.budgetLimitPaise > 0 ? (
                            cat.likelyToExceedBudget ? (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                                Likely to exceed by {formatINR(cat.projectedOveragePaise)}
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                Est. {cat.projectedUsagePct}% of {formatINR(cat.budgetLimitPaise)}
                              </span>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">No budget set</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === 'budgets_goals' ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Smart Budget Advisor ({budgetAdvice.month})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calendar pace: {budgetAdvice.calendarPacePct || 0}% • Remaining spending capacity:{' '}
                  {formatINR(budgetAdvice.remainingSpendingCapacityPaise || 0)} (
                  {formatINR(budgetAdvice.safeDailyAllowancePaise || 0)}/day across{' '}
                  {budgetAdvice.remainingDays || 0} day(s))
                </p>
              </div>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                Changes require your explicit approval
              </span>
            </div>

            {budgetAdvice.budgetsExceedIncome ? (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                Total category budgets ({formatINR(budgetAdvice.totalCategoryBudgetPaise)}) exceed
                your recorded monthly income ({formatINR(budgetAdvice.monthlyIncomePaise)}).
              </div>
            ) : null}

            {(budgetAdvice.recommendations || []).length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                No budget adjustments or new category limits recommended right now.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {budgetAdvice.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {rec.categoryName} ({rec.actionType === 'create' ? 'New Limit' : 'Adjust Limit'})
                        </h4>
                        <span className="text-xs font-bold text-teal-600 tabular-nums dark:text-teal-400">
                          Suggested: {formatINR(rec.recommendedLimitPaise)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {rec.reason}
                      </p>
                    </div>

                    <div className="mt-4 flex justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPendingBudgetApproval(rec)}
                      >
                        Approve & Apply
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Savings Goal Intelligence
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Estimated timelines, monthly contribution pacing, and falling-behind checks
            </p>

            {(analysis.goalIntelligence || []).length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                No savings goals created yet. Create a goal on the Savings Goals page to see AI pacing guidance.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {analysis.goalIntelligence.map((goal) => (
                  <div
                    key={goal.id}
                    className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Target className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {goal.name}
                        </h4>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          goal.isFallingBehind
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {goal.isFallingBehind ? 'Falling Behind' : `${goal.progressPct}%`}
                      </span>
                    </div>

                    <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-teal-600 dark:bg-teal-400"
                        style={{ width: `${Math.min(100, goal.progressPct)}%` }}
                      />
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {goal.advice}
                    </p>

                    <div className="mt-3 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span>
                        Allocated {formatINR(goal.currentAmountPaise)} /{' '}
                        {formatINR(goal.targetAmountPaise)}
                      </span>
                      {goal.estimatedMonthsToGoal !== null ? (
                        <span>Est. timeline: {goal.estimatedMonthsToGoal} month(s)</span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === 'chat' ? <AiChatPanel /> : null}

      {activeTab === 'alerts' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Smart Financial Notifications
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Deduplicated alerts generated from budgets, spending anomalies, goals, and forecasts
                </p>
              </div>
            </div>

            {alertsData.unreadCount > 0 ? (
              <Button size="sm" variant="outline" onClick={handleMarkAllRead}>
                Mark All Read
              </Button>
            ) : null}
          </div>

          {alertsData.alerts.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="No active smart alerts"
              description="Alerts will appear automatically when spending spikes, budgets approach limits, or goals fall behind."
            />
          ) : (
            <div className="space-y-3">
              {alertsData.alerts.map((alert) => {
                const meta = SEVERITY_STYLE[alert.severity] || SEVERITY_STYLE.info;
                const AlertIcon = meta.icon;
                return (
                  <div
                    key={alert.id}
                    className={`flex flex-col justify-between gap-3 rounded-xl border border-l-4 border-slate-200 p-4 sm:flex-row sm:items-center dark:border-slate-800 ${
                      meta.border
                    } ${alert.isRead ? 'opacity-75' : 'bg-teal-50/20 dark:bg-teal-950/15'}`}
                  >
                    <div className="flex items-start gap-3">
                      <AlertIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-600 dark:text-slate-300" />
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {alert.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                          {alert.message}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {!alert.isRead ? (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={Check}
                          onClick={() => handleMarkAlertRead(alert.id)}
                        >
                          Read
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={X}
                        onClick={() => handleDismissAlert(alert.id)}
                      >
                        Dismiss
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        isOpen={Boolean(pendingBudgetApproval)}
        onClose={() => setPendingBudgetApproval(null)}
        onConfirm={handleConfirmApplyBudget}
        loading={applyingBudget}
        variant="primary"
        title="Approve Budget Recommendation"
        description={
          pendingBudgetApproval
            ? `Apply the recommended monthly budget of ${formatINR(
                pendingBudgetApproval.recommendedLimitPaise
              )} for ${pendingBudgetApproval.categoryName} (${pendingBudgetApproval.month})?`
            : ''
        }
        confirmLabel="Approve & Save Budget"
      />
    </div>
  );
}
