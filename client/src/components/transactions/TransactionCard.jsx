import { Pencil, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/currency';
import { formatDate } from '../../utils/date';

export default function TransactionCard({ transaction, onEdit, onDelete }) {
  const isIncome = transaction.type === 'income';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {transaction.description || transaction.categoryName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: transaction.categoryColor || '#64748b' }}
              />
              {transaction.categoryName}
            </span>
            <span>•</span>
            <span>{transaction.paymentMethod}</span>
            <span>•</span>
            <span>{formatDate(transaction.transactionDate)}</span>
          </div>
        </div>

        <span
          className={`shrink-0 text-sm font-bold tabular-nums ${
            isIncome
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {isIncome ? '+' : '-'}
          {formatINR(transaction.amountPaise)}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onEdit(transaction)}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit
        </button>
        <button
          type="button"
          onClick={() => onDelete(transaction)}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </div>
  );
}
