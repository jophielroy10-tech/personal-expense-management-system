import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Download, FileSpreadsheet, FileText, Sparkles } from 'lucide-react';
import Button from '../components/common/Button';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import {
  downloadExcelReport,
  downloadPdfReport,
  getAiAdvisorOverview,
  getMonthlyAnalytics,
} from '../services/api';
import { formatINR } from '../utils/currency';

const REPORT_SCOPES = [
  { value: 'this_month', label: 'Current Month Report' },
  { value: 'previous_month', label: 'Previous Month Report' },
  { value: 'custom', label: 'Custom Date Range' },
  { value: 'annual', label: 'Annual Report' },
  { value: 'all', label: 'All-Time Report' },
];

export default function Reports() {
  const { refreshTick } = useOutletContext() || { refreshTick: 0 };
  const [scope, setScope] = useState('this_month');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [preview, setPreview] = useState(null);
  const [aiPreview, setAiPreview] = useState(null);
  const [includeAi, setIncludeAi] = useState(true);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const buildQueryParams = useCallback(() => {
    if (scope === 'annual') {
      return { preset: 'annual', year };
    }
    if (scope === 'custom') {
      return { preset: 'custom', startDate, endDate };
    }
    return { preset: scope };
  }, [scope, year, startDate, endDate]);

  const loadPreview = useCallback(async () => {
    if (scope === 'custom' && (!startDate || !endDate || startDate > endDate)) {
      return;
    }

    setLoadingPreview(true);
    setError('');
    try {
      const params =
        scope === 'annual' ? { year } : scope === 'custom' ? { preset: 'custom', startDate, endDate } : { preset: scope };
      const [res, aiRes] = await Promise.all([
        getMonthlyAnalytics(params),
        getAiAdvisorOverview({ ...params, includeLlm: 'false' }).catch(() => null),
      ]);
      setPreview(res.data);
      setAiPreview(aiRes?.data || null);
    } catch (err) {
      setError(err.message || 'Failed to preview report metrics.');
    } finally {
      setLoadingPreview(false);
    }
  }, [scope, year, startDate, endDate]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview, refreshTick]);

  const validateCustomIfNeeded = () => {
    if (scope === 'custom') {
      if (!startDate || !endDate) {
        setError('Select both start and end dates for a custom date range report.');
        return false;
      }
      if (startDate > endDate) {
        setError('Start date cannot be after end date.');
        return false;
      }
    }
    return true;
  };

  const handleDownloadExcel = async () => {
    setError('');
    setSuccessMsg('');
    if (!validateCustomIfNeeded()) return;

    setDownloadingExcel(true);
    try {
      const filename = await downloadExcelReport(buildQueryParams());
      setSuccessMsg(`Downloaded Excel workbook: ${filename}`);
    } catch (err) {
      setError(err.message || 'Failed to generate Excel report.');
    } finally {
      setDownloadingExcel(false);
    }
  };

  const handleDownloadPdf = async () => {
    setError('');
    setSuccessMsg('');
    if (!validateCustomIfNeeded()) return;

    setDownloadingPdf(true);
    try {
      const filename = await downloadPdfReport({
        ...buildQueryParams(),
        includeAi: includeAi ? 'true' : 'false',
      });
      setSuccessMsg(`Downloaded PDF report: ${filename}`);
    } catch (err) {
      setError(err.message || 'Failed to generate PDF report.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const summary = preview?.summary || {
    totalIncomePaise: 0,
    totalExpensesPaise: 0,
    netSavingsPaise: 0,
    savingsRate: 0,
    transactionCount: 0,
  };
  const availableYears = preview?.availableYears || [new Date().getFullYear()];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Financial Reports & Exports
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Generate multi-sheet Excel workbooks (.xlsx) and formatted PDF summaries directly from your local SQLite ledger.
        </p>

        <div className="mt-5 flex flex-wrap gap-2">
          {REPORT_SCOPES.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => {
                setScope(item.value);
                setError('');
                setSuccessMsg('');
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                scope === item.value
                  ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {scope === 'annual' ? (
          <div className="mt-4 w-48 space-y-1.5">
            <label
              htmlFor="report-year"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Report Year
            </label>
            <select
              id="report-year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {scope === 'custom' ? (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:max-w-lg">
            <Input
              label="Start Date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <Input
              label="End Date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        ) : null}
      </section>

      {error ? <ErrorMessage message={error} /> : null}
      {successMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {successMsg}
        </div>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Selected Scope Preview
        </h3>
        {loadingPreview ? (
          <Loader label="Calculating preview..." className="py-6" />
        ) : (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Transactions</dt>
              <dd className="mt-1 text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {summary.transactionCount}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Income</dt>
              <dd className="mt-1 text-lg font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {formatINR(summary.totalIncomePaise)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Expenses</dt>
              <dd className="mt-1 text-lg font-bold text-rose-600 tabular-nums dark:text-rose-400">
                {formatINR(summary.totalExpensesPaise)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Net Savings</dt>
              <dd className="mt-1 text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatINR(summary.netSavingsPaise)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Savings Rate</dt>
              <dd className="mt-1 text-lg font-bold text-teal-600 tabular-nums dark:text-teal-400">
                {summary.savingsRate}%
              </dd>
            </div>
          </dl>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Excel Workbook (.xlsx)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Generated via ExcelJS with INR formatting & totals
                </p>
              </div>
            </div>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-xs text-slate-600 dark:text-slate-300">
              <li>Savings Summary & Financial Ratios worksheet</li>
              <li>Income Records & Expense Records with automatic totals</li>
              <li>Monthly Summaries & Category-Wise Expense breakdown</li>
              <li>Budget Summary & Savings Goals status sheets</li>
            </ul>
          </div>

          <div className="mt-6">
            <Button
              leftIcon={Download}
              loading={downloadingExcel}
              onClick={handleDownloadExcel}
              className="w-full sm:w-auto"
            >
              Download Excel Report
            </Button>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <FileText className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  PDF Financial Summary (.pdf)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Formatted printable report via PDFKit
                </p>
              </div>
            </div>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-xs text-slate-600 dark:text-slate-300">
              <li>Income, expenses, net savings, and category-wise breakdown</li>
              <li>Monthly comparison, budget performance, and savings goals</li>
              <li>AI spending behavior analysis &amp; actionable recommendations</li>
              <li>Future spending estimates (labeled as non-guaranteed estimates)</li>
            </ul>

            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeAi}
                onChange={(e) => setIncludeAi(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              Enhance executive narrative with configured AI provider (when key is set)
            </label>
          </div>

          <div className="mt-6">
            <Button
              variant="secondary"
              leftIcon={Download}
              loading={downloadingPdf}
              onClick={handleDownloadPdf}
              className="w-full sm:w-auto"
            >
              Download AI PDF Report
            </Button>
          </div>
        </section>
      </div>

      {aiPreview ? (
        <section className="rounded-2xl border border-teal-200 bg-teal-50/40 p-5 shadow-xs dark:border-teal-900/60 dark:bg-teal-950/20">
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300">
            <Sparkles className="h-4 w-4" />
            AI Sections Included in PDF Report
          </div>
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {aiPreview.executiveSummary?.headline}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {aiPreview.executiveSummary?.summary}
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Recommendations included: {aiPreview.analysis?.recommendations?.length || 0}
            </span>
            <span>•</span>
            <span>
              Spending patterns included: {aiPreview.analysis?.spendingPatterns?.length || 0}
            </span>
            <span>•</span>
            <span>
              Forecast status:{' '}
              {aiPreview.predictions?.endOfMonthForecast?.hasSufficientData
                ? `Est. ${formatINR(aiPreview.predictions.endOfMonthForecast.predictedTotalPaise)}`
                : 'Insufficient history notice included'}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
