import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingUp } from 'lucide-react';
import EmptyState from '../common/EmptyState';
import { formatINR, formatRupeesCompact } from '../../utils/currency';

function SavingsTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {formatINR(Math.round(Number(entry.value) * 100))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SavingsChart({ data = [], theme = 'light' }) {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const hasAnyData = data.some((d) => d.income > 0 || d.expenses > 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Savings Trend
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monthly net savings & cumulative reserve trajectory
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Monthly Net
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Cumulative
          </span>
        </div>
      </div>

      {!hasAnyData ? (
        <EmptyState
          icon={TrendingUp}
          title="No savings trend data yet"
          description="Record transactions across months to track your savings trajectory."
        />
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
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
              <Tooltip content={<SavingsTooltip />} />
              <Line
                type="monotone"
                dataKey="netSavings"
                name="Monthly Net"
                stroke="#6366f1"
                strokeWidth={2.25}
                dot={{ r: 3.5 }}
              />
              <Line
                type="monotone"
                dataKey="cumulativeSavings"
                name="Cumulative"
                stroke="#10b981"
                strokeWidth={2.25}
                dot={{ r: 3.5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
