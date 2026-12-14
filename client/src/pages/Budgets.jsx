import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { PieChart, Plus, Settings2, Wallet } from 'lucide-react';
import BudgetCard from '../components/budgets/BudgetCard';
import BudgetForm from '../components/budgets/BudgetForm';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import EmptyState from '../components/common/EmptyState';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import Modal from '../components/common/Modal';
import SummaryCard from '../components/dashboard/SummaryCard';
import {
  createBudget,
  deleteBudget,
  getBudgets,
  getCategories,
  updateBudget,
  updateBudgetThresholds,
} from '../services/api';
import { formatINR } from '../utils/currency';

function getCurrentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function Budgets() {
  const { refreshTick } = useOutletContext() || { refreshTick: 0 };
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthValue());
  const [budgetData, setBudgetData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [thresholdsModalOpen, setThresholdsModalOpen] = useState(false);
  const [warningPctInput, setWarningPctInput] = useState('75');
  const [criticalPctInput, setCriticalPctInput] = useState('90');
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [thresholdError, setThresholdError] = useState('');

  const loadBudgets = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [budgetsRes, categoriesRes] = await Promise.all([
        getBudgets(selectedMonth),
        getCategories('expense'),
      ]);
      setBudgetData(budgetsRes.data);
      setCategories(categoriesRes.data || []);
      if (budgetsRes.data?.thresholds) {
        setWarningPctInput(String(budgetsRes.data.thresholds.warningPct));
        setCriticalPctInput(String(budgetsRes.data.thresholds.criticalPct));
      }
    } catch (err) {
      setError(err.message || 'Failed to load budgets.');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    loadBudgets();
  }, [loadBudgets, refreshTick]);

  const handleSaveBudget = async (payload) => {
    if (editingBudget) {
      await updateBudget(editingBudget.id, payload);
    } else {
      await createBudget(payload);
    }
    setFormModalOpen(false);
    setEditingBudget(null);
    await loadBudgets();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteBudget(deleteTarget.id);
      setDeleteTarget(null);
      await loadBudgets();
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveThresholds = async (event) => {
    event.preventDefault();
    setThresholdError('');

    const warningPct = Number(warningPctInput);
    const criticalPct = Number(criticalPctInput);
    if (!Number.isInteger(warningPct) || warningPct < 1 || warningPct > 99) {
      setThresholdError('Warning threshold must be an integer between 1 and 99.');
      return;
    }
    if (!Number.isInteger(criticalPct) || criticalPct < 2 || criticalPct > 100) {
      setThresholdError('Critical threshold must be an integer between 2 and 100.');
      return;
    }
    if (warningPct >= criticalPct) {
      setThresholdError('Warning threshold must be lower than critical threshold.');
      return;
    }

    setSavingThresholds(true);
    try {
      await updateBudgetThresholds({ warningPct, criticalPct });
      setThresholdsModalOpen(false);
      await loadBudgets();
    } catch (err) {
      setThresholdError(err.message || 'Failed to save warning thresholds.');
    } finally {
      setSavingThresholds(false);
    }
  };

  const budgets = budgetData?.budgets || [];
  const summary = budgetData?.summary || {
    totalBudgetLimitPaise: 0,
    totalMonthExpensesPaise: 0,
    remainingOverallPaise: 0,
    budgetCount: 0,
  };

  const availableExpenseCategories = useMemo(() => {
    const usedIds = new Set(budgets.map((b) => b.categoryId).filter(Boolean));
    return categories.filter((c) => !usedIds.has(c.id));
  }, [categories, budgets]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Monthly Budgets
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Set category-wise or overall spending limits and monitor warning thresholds ({budgetData?.thresholds?.warningPct ?? 75}% / {budgetData?.thresholds?.criticalPct ?? 90}% / 100%).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="month"
            aria-label="Filter budgets by month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <Button
            variant="outline"
            size="sm"
            leftIcon={Settings2}
            onClick={() => setThresholdsModalOpen(true)}
          >
            Thresholds
          </Button>
          <Button
            size="sm"
            leftIcon={Plus}
            onClick={() => {
              setEditingBudget(null);
              setFormModalOpen(true);
            }}
          >
            Create Budget
          </Button>
        </div>
      </div>

      {error ? <ErrorMessage message={error} onRetry={loadBudgets} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          title="Planned Budget Total"
          value={formatINR(summary.totalBudgetLimitPaise)}
          subtitle={`${summary.budgetCount} budget(s) for ${selectedMonth}`}
          icon={PieChart}
          tone="teal"
        />
        <SummaryCard
          title="Month Expenses"
          value={formatINR(summary.totalMonthExpensesPaise)}
          subtitle={`Recorded in ${selectedMonth}`}
          icon={Wallet}
          tone="rose"
        />
        <SummaryCard
          title="Remaining Capacity"
          value={formatINR(summary.remainingOverallPaise)}
          trendPositive={summary.remainingOverallPaise >= 0}
          subtitle={summary.remainingOverallPaise >= 0 ? 'under planned limit' : 'over planned limit'}
          icon={PieChart}
          tone="indigo"
        />
      </div>

      {loading && !budgetData ? (
        <Loader fullHeight label="Loading monthly budgets..." />
      ) : budgets.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <EmptyState
            icon={PieChart}
            title={`No budgets set for ${selectedMonth}`}
            description="Create category spending limits (e.g. Food ₹5,000) or an overall monthly limit to track usage and warnings."
            actionLabel="Create Budget"
            onAction={() => {
              setEditingBudget(null);
              setFormModalOpen(true);
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {budgets.map((budget) => (
            <BudgetCard
              key={budget.id}
              budget={budget}
              onEdit={(item) => {
                setEditingBudget(item);
                setFormModalOpen(true);
              }}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <Modal
        isOpen={formModalOpen}
        onClose={() => {
          setFormModalOpen(false);
          setEditingBudget(null);
        }}
        title={editingBudget ? 'Edit Budget' : 'Create Monthly Budget'}
      >
        <BudgetForm
          initialData={editingBudget}
          defaultMonth={selectedMonth}
          expenseCategories={editingBudget ? categories : availableExpenseCategories}
          onSubmit={handleSaveBudget}
          onCancel={() => {
            setFormModalOpen(false);
            setEditingBudget(null);
          }}
        />
      </Modal>

      <Modal
        isOpen={thresholdsModalOpen}
        onClose={() => setThresholdsModalOpen(false)}
        title="Configure Budget Warning Thresholds"
        description="Customize default percentage alerts (75% warning, 90% critical by default)."
        size="sm"
      >
        <form onSubmit={handleSaveThresholds} className="space-y-4">
          {thresholdError ? <ErrorMessage message={thresholdError} /> : null}
          <Input
            label="Warning Threshold (%)"
            type="number"
            min="1"
            max="99"
            value={warningPctInput}
            onChange={(e) => setWarningPctInput(e.target.value)}
            required
          />
          <Input
            label="Critical Threshold (%)"
            type="number"
            min="2"
            max="100"
            value={criticalPctInput}
            onChange={(e) => setCriticalPctInput(e.target.value)}
            required
          />
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setThresholdsModalOpen(false)}
              disabled={savingThresholds}
            >
              Cancel
            </Button>
            <Button type="submit" loading={savingThresholds}>
              Save Thresholds
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Delete Budget"
        description={`Delete the ${deleteTarget?.categoryName || ''} budget for ${
          deleteTarget?.month || ''
        }? Recorded transactions will not be affected.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
