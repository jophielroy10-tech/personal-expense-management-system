import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity } from 'lucide-react';
import EmptyState from '../common/EmptyState';
import { formatINR, formatRupeesCompact } from '../../utils/currency';

function CashFlowTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Net Cash Flow</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {formatINR(point.netSavingsPaise)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Income</span>
          <span className="text-emerald-600 dark:text-emerald-400">{formatINR(point.incomePaise)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Expenses</span>
          <span className="text-rose-600 dark:text-rose-400">{formatINR(point.expensesPaise)}</span>
        </div>
      </div>
    </div>
  );
}

export default function MonthlyChart({ data = [], theme = 'light' }) {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const hasAnyData = data.some((d) => d.income > 0 || d.expenses > 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Monthly Cash Flow
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Monthly net cash surplus or deficit (Income − Expenses)
        </p>
      </div>

      {!hasAnyData ? (
        <EmptyState
          icon={Activity}
          title="No cash flow data yet"
          description="Log income and expenses to visualize your monthly cash flow."
        />
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="cashFlowGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0d9488" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#0d9488" stopOpacity={0} />
                </linearGradient>
              </defs>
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
              <ReferenceLine y={0} stroke={tickColor} strokeDasharray="2 2" />
              <Tooltip content={<CashFlowTooltip />} />
              <Area
                type="monotone"
                dataKey="netSavings"
                name="Net Cash Flow"
                stroke="#0d9488"
                strokeWidth={2.25}
                fill="url(#cashFlowGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
