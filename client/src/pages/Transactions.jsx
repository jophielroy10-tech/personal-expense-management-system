import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, IndianRupee, Plus, ScanLine } from 'lucide-react';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import Modal from '../components/common/Modal';
import SummaryCard from '../components/dashboard/SummaryCard';
import ExpenseScannerModal from '../components/transactions/ExpenseScannerModal';
import TransactionFilter from '../components/transactions/TransactionFilter';
import TransactionForm from '../components/transactions/TransactionForm';
import TransactionTable from '../components/transactions/TransactionTable';
import { useTransactions } from '../hooks/useTransactions';
import { formatINR } from '../utils/currency';

export default function Transactions() {
  const { refreshTick } = useOutletContext() || { refreshTick: 0 };
  const {
    filters,
    setFilters,
    transactions,
    categories,
    summary,
    loading,
    error,
    reload,
    addEntry,
    editEntry,
    removeEntry,
    addCustomCategory,
  } = useTransactions({ preset: 'this_month' });

  const [modalOpen, setModalOpen] = useState(false);
  const [defaultModalType, setDefaultModalType] = useState('expense');
  const [editingItem, setEditingItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    if (refreshTick > 0) {
      reload();
    }
  }, [refreshTick, reload]);

  const handleOpenAdd = (type = 'expense') => {
    setEditingItem(null);
    setDefaultModalType(type);
    setModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
    setDefaultModalType(item.type);
    setModalOpen(true);
  };

  const handleFormSubmit = async (payload) => {
    if (editingItem) {
      await editEntry(editingItem.id, payload);
    } else {
      await addEntry(payload);
    }
    setModalOpen(false);
    setEditingItem(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeEntry(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleResetFilters = () => {
    setFilters({
      type: '',
      categoryId: '',
      paymentMethod: '',
      search: '',
      preset: 'this_month',
      startDate: '',
      endDate: '',
      page: 1,
      limit: 50,
    });
  };

  const netPaise = (summary.totalIncomePaise || 0) - (summary.totalExpensesPaise || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Expenses & Transaction History
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track expenses and income with search, category, payment method, and date filters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" leftIcon={ScanLine} onClick={() => setScannerOpen(true)}>
            Scan Receipt / Note
          </Button>
          <Button variant="secondary" leftIcon={Plus} onClick={() => handleOpenAdd('income')}>
            Add Income
          </Button>
          <Button leftIcon={Plus} onClick={() => handleOpenAdd('expense')}>
            Add Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          title="Filtered Income"
          value={formatINR(summary.totalIncomePaise)}
          subtitle="matching filters"
          icon={ArrowDownCircle}
          tone="emerald"
        />
        <SummaryCard
          title="Filtered Expenses"
          value={formatINR(summary.totalExpensesPaise)}
          subtitle="matching filters"
          icon={ArrowUpCircle}
          tone="rose"
        />
        <SummaryCard
          title="Filtered Net Cash Flow"
          value={formatINR(netPaise)}
          subtitle={`${summary.transactionCount} entries`}
          icon={IndianRupee}
          tone="teal"
        />
      </div>

      <TransactionFilter
        filters={filters}
        onChange={setFilters}
        categories={categories}
        showTypeFilter
        onReset={handleResetFilters}
      />

      <TransactionTable
        transactions={transactions}
        loading={loading}
        error={error}
        onRetry={reload}
        onEdit={handleOpenEdit}
        onDelete={setDeleteTarget}
        emptyTitle="No transactions match these filters"
        emptyDescription="Record an expense or income entry, or widen your date and category filters."
        actionLabel="Add Expense"
        onAction={() => handleOpenAdd('expense')}
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingItem(null);
        }}
        title={editingItem ? 'Edit Transaction' : 'New Transaction'}
      >
        <TransactionForm
          initialData={editingItem}
          defaultType={defaultModalType}
          categories={categories}
          onCreateCategory={addCustomCategory}
          onSubmit={handleFormSubmit}
          onCancel={() => {
            setModalOpen(false);
            setEditingItem(null);
          }}
        />
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Delete Transaction"
        description={`Are you sure you want to delete "${
          deleteTarget?.description || deleteTarget?.categoryName || 'this transaction'
        }" (${formatINR(deleteTarget?.amountPaise || 0)})?`}
        confirmLabel="Delete"
      />

      <ExpenseScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        categories={categories}
        onSaved={() => {
          reload();
        }}
      />
    </div>
  );
}
