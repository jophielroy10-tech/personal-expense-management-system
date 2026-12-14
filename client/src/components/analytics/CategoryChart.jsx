import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { PieChart as PieIcon } from 'lucide-react';
import EmptyState from '../common/EmptyState';
import { formatINR } from '../../utils/currency';

function CategoryTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="font-semibold text-slate-900 dark:text-slate-100">{item.categoryName}</p>
      <p className="mt-1 font-medium text-slate-700 tabular-nums dark:text-slate-200">
        {formatINR(item.totalPaise)} ({item.percentage}%)
      </p>
    </div>
  );
}

export default function CategoryChart({ data = [] }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Expense Category Breakdown
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Share of spending across categories
        </p>
      </div>

      {data.length === 0 ? (
        <EmptyState
          icon={PieIcon}
          title="No expenses in this period"
          description="Expense distribution will appear once expenses are recorded."
        />
      ) : (
        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
          <div className="h-60 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="totalPaise"
                  nameKey="categoryName"
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={2}
                >
                  {data.map((entry) => (
                    <Cell key={entry.categoryId} fill={entry.color || '#64748b'} />
                  ))}
                </Pie>
                <Tooltip content={<CategoryTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <ul className="space-y-2.5">
            {data.slice(0, 6).map((item) => (
              <li key={item.categoryId} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color || '#64748b' }}
                  />
                  <span className="truncate font-medium">{item.categoryName}</span>
                </span>
                <span className="shrink-0 font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatINR(item.totalPaise)} ({item.percentage}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
