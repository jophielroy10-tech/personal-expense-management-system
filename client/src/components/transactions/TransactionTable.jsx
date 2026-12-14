import { ArrowLeftRight, Pencil, Trash2 } from 'lucide-react';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import TransactionCard from './TransactionCard';
import { formatINR } from '../../utils/currency';
import { formatDate } from '../../utils/date';

export default function TransactionTable({
  transactions = [],
  loading = false,
  error = '',
  onRetry = null,
  onEdit,
  onDelete,
  emptyTitle = 'No transactions found',
  emptyDescription = 'Try adjusting your filters or record a new entry.',
  actionLabel = '',
  onAction = null,
}) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Loader fullHeight label="Loading transactions..." />
      </div>
    );
  }

  if (error) {
    return <ErrorMessage title="Unable to load transactions" message={error} onRetry={onRetry} />;
  }

  if (transactions.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={ArrowLeftRight}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={actionLabel}
          onAction={onAction}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {transactions.map((tx) => (
          <TransactionCard key={tx.id} transaction={tx} onEdit={onEdit} onDelete={onDelete} />
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs md:block dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <th className="px-5 py-3.5">Date</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5">Description</th>
                <th className="px-5 py-3.5">Method</th>
                <th className="px-5 py-3.5 text-right">Amount</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.map((tx) => {
                const isIncome = tx.type === 'income';
                return (
                  <tr
                    key={tx.id}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-600 tabular-nums dark:text-slate-300">
                      {formatDate(tx.transactionDate)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: tx.categoryColor || '#64748b' }}
                        />
                        {tx.categoryName}
                      </span>
                    </td>
                    <td className="max-w-xs px-5 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                      <div className="truncate">{tx.description || '—'}</div>
                      {tx.sourceType && tx.sourceType !== 'manual' ? (
                        <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                          {tx.sourceType === 'refund_scan' ? 'Refund Scan' : 'Scanned'}
                          {tx.referenceNumber ? ` · ${tx.referenceNumber}` : ''}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-600 dark:text-slate-300">
                      {tx.paymentMethod}
                    </td>
                    <td
                      className={`whitespace-nowrap px-5 py-3.5 text-right font-semibold tabular-nums ${
                        isIncome
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isIncome ? '+' : '-'}
                      {formatINR(tx.amountPaise)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEdit(tx)}
                          aria-label={`Edit transaction ${tx.description || tx.categoryName}`}
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`Delete transaction ${tx.description || tx.categoryName}`}
                          className="rounded-lg p-1.5 text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
