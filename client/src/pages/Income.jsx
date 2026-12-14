import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, Wallet } from 'lucide-react';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import Modal from '../components/common/Modal';
import SummaryCard from '../components/dashboard/SummaryCard';
import TransactionFilter from '../components/transactions/TransactionFilter';
import TransactionForm from '../components/transactions/TransactionForm';
import TransactionTable from '../components/transactions/TransactionTable';
import { useTransactions } from '../hooks/useTransactions';
import { formatINR } from '../utils/currency';

export default function Income() {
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
  } = useTransactions({ type: 'income', preset: 'this_month' });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (refreshTick > 0) {
      reload();
    }
  }, [refreshTick, reload]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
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
      type: 'income',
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Income History
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Add, edit, filter, and manage all income sources in INR (₹).
          </p>
        </div>

        <Button leftIcon={Plus} onClick={handleOpenAdd}>
          Add Income
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SummaryCard
          title="Filtered Total Income"
          value={formatINR(summary.totalIncomePaise)}
          subtitle={`${summary.transactionCount} income entries`}
          icon={Wallet}
          tone="emerald"
        />
        <SummaryCard
          title="Available Categories"
          value={String(categories.length)}
          subtitle="Default & custom income categories"
          icon={Plus}
          tone="teal"
        />
      </div>

      <TransactionFilter
        filters={filters}
        onChange={setFilters}
        categories={categories}
        lockedType="income"
        onReset={handleResetFilters}
      />

      <TransactionTable
        transactions={transactions}
        loading={loading}
        error={error}
        onRetry={reload}
        onEdit={handleOpenEdit}
        onDelete={setDeleteTarget}
        emptyTitle="No income records found"
        emptyDescription="Record salary, business, freelance, or other income to track earnings."
        actionLabel="Add Income"
        onAction={handleOpenAdd}
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingItem(null);
        }}
        title={editingItem ? 'Edit Income Entry' : 'Add Income Entry'}
      >
        <TransactionForm
          initialData={editingItem}
          defaultType="income"
          lockType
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
        title="Delete Income Entry"
        description={`Are you sure you want to delete "${
          deleteTarget?.description || deleteTarget?.categoryName || 'this entry'
        }" (${formatINR(deleteTarget?.amountPaise || 0)})?`}
        confirmLabel="Delete"
      />
    </div>
  );
}
