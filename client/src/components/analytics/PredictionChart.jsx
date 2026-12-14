import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sparkles } from 'lucide-react';
import EmptyState from '../common/EmptyState';
import { formatINR, formatRupeesCompact } from '../../utils/currency';

function PredictionTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) =>
          entry.value !== null && entry.value !== undefined ? (
            <div key={entry.dataKey} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
                {entry.name}
              </span>
              <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {formatINR(Math.round(Number(entry.value) * 100))}
              </span>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}

export default function PredictionChart({ predictions, theme = 'light' }) {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const series = predictions?.forecastChartSeries || [];
  const hasAny = series.some((d) => (d.actualExpenses || 0) > 0 || (d.projectedExpenses || 0) > 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Spending Trend & Forecast
            </h2>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Estimate
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Historical monthly expenses vs projected next-month estimate (not guaranteed)
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Actual Expenses
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Projected Estimate
          </span>
        </div>
      </div>

      {!hasAny ? (
        <EmptyState
          icon={Sparkles}
          title="Insufficient data for spending trend chart"
          description="Record expense transactions across at least 2 months to visualize forecasted spending."
        />
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: tickColor, fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: tickColor, fontSize: 12 }}
                tickFormatter={(value) => formatRupeesCompact(value)}
              />
              <Tooltip content={<PredictionTooltip />} />
              <Bar
                dataKey="actualExpenses"
                name="Actual Expenses"
                fill="#f43f5e"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="projectedExpenses"
                name="Projected Estimate"
                fill="#6366f1"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
