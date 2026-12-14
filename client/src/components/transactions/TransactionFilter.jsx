import { RotateCcw, Search } from 'lucide-react';
import Button from '../common/Button';
import Input from '../common/Input';
import { DATE_FILTER_PRESETS } from '../../utils/date';

const PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Debit card',
  'Credit card',
  'Bank transfer',
  'Other',
];

export default function TransactionFilter({
  filters,
  onChange,
  categories = [],
  showTypeFilter = false,
  lockedType = '',
  onReset,
}) {
  const visibleCategories = lockedType
    ? categories.filter((c) => c.type === lockedType)
    : filters.type
    ? categories.filter((c) => c.type === filters.type)
    : categories;

  const updateField = (key, value) => {
    onChange((prev) => ({
      ...prev,
      [key]: value,
      page: 1,
      ...(key === 'preset' && value !== 'custom' ? { startDate: '', endDate: '' } : {}),
      ...(key === 'type' ? { categoryId: '' } : {}),
    }));
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Input
            placeholder="Search description, category, or method..."
            leftIcon={Search}
            value={filters.search}
            onChange={(e) => updateField('search', e.target.value)}
            aria-label="Search transactions"
          />
        </div>

        <div className={showTypeFilter ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <select
            aria-label="Filter by date range"
            value={filters.preset}
            onChange={(e) => updateField('preset', e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {DATE_FILTER_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        {showTypeFilter ? (
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by transaction type"
              value={filters.type}
              onChange={(e) => updateField('type', e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">All types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>
          </div>
        ) : null}

        <div className={showTypeFilter ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <select
            aria-label="Filter by category"
            value={filters.categoryId}
            onChange={(e) => updateField('categoryId', e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All categories</option>
            {visibleCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 lg:col-span-2">
          <select
            aria-label="Filter by payment method"
            value={filters.paymentMethod}
            onChange={(e) => updateField('paymentMethod', e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>

          {onReset ? (
            <Button
              variant="outline"
              size="md"
              onClick={onReset}
              aria-label="Reset filters"
              title="Reset filters"
              className="shrink-0 px-3"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>

      {filters.preset === 'custom' ? (
        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
          <Input
            label="From Date"
            type="date"
            value={filters.startDate}
            onChange={(e) => updateField('startDate', e.target.value)}
          />
          <Input
            label="To Date"
            type="date"
            value={filters.endDate}
            onChange={(e) => updateField('endDate', e.target.value)}
          />
        </div>
      ) : null}
    </section>
  );
}
