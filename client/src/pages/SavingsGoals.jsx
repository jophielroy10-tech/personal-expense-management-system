import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { CheckCircle2, PiggyBank, Plus, Target } from 'lucide-react';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import EmptyState from '../components/common/EmptyState';
import ErrorMessage from '../components/common/ErrorMessage';
import Loader from '../components/common/Loader';
import Modal from '../components/common/Modal';
import SummaryCard from '../components/dashboard/SummaryCard';
import GoalCard from '../components/goals/GoalCard';
import GoalContribution from '../components/goals/GoalContribution';
import GoalForm from '../components/goals/GoalForm';
import {
  addGoalContribution,
  createGoal,
  deleteGoal,
  deleteGoalContribution,
  getGoalDetails,
  getGoals,
  updateGoal,
  updateGoalContribution,
} from '../services/api';
import { formatINR } from '../utils/currency';

export default function SavingsGoals() {
  const { refreshTick } = useOutletContext() || { refreshTick: 0 };
  const [goalsData, setGoalsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [activeGoalForContrib, setActiveGoalForContrib] = useState(null);
  const [contributions, setContributions] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadGoals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getGoals();
      setGoalsData(res.data);
    } catch (err) {
      setError(err.message || 'Failed to load savings goals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGoals();
  }, [loadGoals, refreshTick]);

  const openContributionPanel = async (goal) => {
    setActiveGoalForContrib(goal);
    setLoadingHistory(true);
    try {
      const res = await getGoalDetails(goal.id);
      setActiveGoalForContrib(res.data.goal);
      setContributions(res.data.contributions || []);
    } catch {
      setContributions([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleSaveGoal = async (payload) => {
    if (editingGoal) {
      await updateGoal(editingGoal.id, payload);
    } else {
      await createGoal(payload);
    }
    setGoalModalOpen(false);
    setEditingGoal(null);
    await loadGoals();
  };

  const handleConfirmDeleteGoal = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteGoal(deleteTarget.id);
      setDeleteTarget(null);
      await loadGoals();
    } finally {
      setDeleting(false);
    }
  };

  const refreshActiveGoalDetails = async (goalId) => {
    const [detailsRes] = await Promise.all([getGoalDetails(goalId), loadGoals()]);
    setActiveGoalForContrib(detailsRes.data.goal);
    setContributions(detailsRes.data.contributions || []);
  };

  const handleAddContribution = async (goalId, payload) => {
    await addGoalContribution(goalId, payload);
    await refreshActiveGoalDetails(goalId);
  };

  const handleEditContribution = async (goalId, contributionId, payload) => {
    await updateGoalContribution(goalId, contributionId, payload);
    await refreshActiveGoalDetails(goalId);
  };

  const handleDeleteContribution = async (goalId, contributionId) => {
    await deleteGoalContribution(goalId, contributionId);
    await refreshActiveGoalDetails(goalId);
  };

  const goals = goalsData?.goals || [];
  const summary = goalsData?.summary || {
    totalGoals: 0,
    activeCount: 0,
    completedCount: 0,
    totalTargetPaise: 0,
    totalAllocatedPaise: 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Savings Goals
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Allocate existing savings toward targets like Laptop, Education, Emergency fund, or Travel without double-counting cash flow.
          </p>
        </div>

        <Button
          leftIcon={Plus}
          onClick={() => {
            setEditingGoal(null);
            setGoalModalOpen(true);
          }}
        >
          Create Goal
        </Button>
      </div>

      {error ? <ErrorMessage message={error} onRetry={loadGoals} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          title="Total Target"
          value={formatINR(summary.totalTargetPaise)}
          subtitle={`${summary.totalGoals} goal(s)`}
          icon={Target}
          tone="teal"
        />
        <SummaryCard
          title="Total Allocated"
          value={formatINR(summary.totalAllocatedPaise)}
          subtitle={`${summary.activeCount} active goal(s)`}
          icon={PiggyBank}
          tone="indigo"
        />
        <SummaryCard
          title="Completed Goals"
          value={String(summary.completedCount)}
          subtitle="100% funded targets"
          icon={CheckCircle2}
          tone="emerald"
        />
      </div>

      {loading && !goalsData ? (
        <Loader fullHeight label="Loading savings goals..." />
      ) : goals.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <EmptyState
            icon={Target}
            title="No savings goals created yet"
            description="Create a goal for an Emergency fund, Laptop, Education, Travel, or custom milestone."
            actionLabel="Create Goal"
            onAction={() => {
              setEditingGoal(null);
              setGoalModalOpen(true);
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              onContribute={openContributionPanel}
              onViewHistory={openContributionPanel}
              onEdit={(item) => {
                setEditingGoal(item);
                setGoalModalOpen(true);
              }}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <Modal
        isOpen={goalModalOpen}
        onClose={() => {
          setGoalModalOpen(false);
          setEditingGoal(null);
        }}
        title={editingGoal ? 'Edit Savings Goal' : 'Create Savings Goal'}
      >
        <GoalForm
          initialData={editingGoal}
          onSubmit={handleSaveGoal}
          onCancel={() => {
            setGoalModalOpen(false);
            setEditingGoal(null);
          }}
        />
      </Modal>

      <Modal
        isOpen={Boolean(activeGoalForContrib)}
        onClose={() => {
          setActiveGoalForContrib(null);
          setContributions([]);
        }}
        title={activeGoalForContrib ? `Manage Allocations — ${activeGoalForContrib.name}` : 'Contributions'}
        size="lg"
      >
        {activeGoalForContrib ? (
          <GoalContribution
            goal={activeGoalForContrib}
            contributions={contributions}
            loadingHistory={loadingHistory}
            onAddContribution={handleAddContribution}
            onEditContribution={handleEditContribution}
            onDeleteContribution={handleDeleteContribution}
          />
        ) : null}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteGoal}
        loading={deleting}
        title="Delete Savings Goal"
        description={`Delete "${deleteTarget?.name || ''}" and its contribution history? Your income and expense ledger will remain untouched.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
