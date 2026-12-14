import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import Button from '../common/Button';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Input from '../common/Input';
import Loader from '../common/Loader';
import { formatINR, paiseToInputValue, rupeesToPaise } from '../../utils/currency';
import { formatDate, getTodayISO } from '../../utils/date';

export default function GoalContribution({
  goal,
  contributions = [],
  loadingHistory = false,
  onAddContribution,
  onEditContribution,
  onDeleteContribution,
}) {
  const [editingContribution, setEditingContribution] = useState(null);
  const [amountInput, setAmountInput] = useState('');
  const [contributionDate, setContributionDate] = useState(getTodayISO());
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState('');

  const startEdit = (item) => {
    setEditingContribution(item);
    setAmountInput(paiseToInputValue(item.amountPaise));
    setContributionDate(item.contributionDate);
    setNote(item.note || '');
    setError('');
  };

  const resetForm = () => {
    setEditingContribution(null);
    setAmountInput('');
    setContributionDate(getTodayISO());
    setNote('');
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const amountPaise = rupeesToPaise(amountInput);
    if (!amountPaise) {
      setError('Contribution amount must be a valid positive INR value.');
      return;
    }

    if (!contributionDate) {
      setError('Contribution date is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        amountPaise,
        contributionDate,
        note: note.trim(),
      };
      if (editingContribution) {
        await onEditContribution(goal.id, editingContribution.id, payload);
      } else {
        await onAddContribution(goal.id, payload);
      }
      resetForm();
    } catch (err) {
      setError(err.message || 'Failed to save contribution.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item) => {
    setDeletingId(item.id);
    setError('');
    try {
      await onDeleteContribution(goal.id, item.id);
      if (editingContribution?.id === item.id) {
        resetForm();
      }
    } catch (err) {
      setError(err.message || 'Failed to delete contribution.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300">
        Allocating funds to <span className="font-semibold">{goal.name}</span> tracks saved
        reserves without adding duplicate income or expense entries to your cash flow.
      </div>

      {error ? <ErrorMessage message={error} /> : null}

      <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {editingContribution ? 'Edit Allocation' : 'Add Allocation'}
        </h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Amount (₹)"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 5000"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            required
          />
          <Input
            label="Date"
            type="date"
            value={contributionDate}
            onChange={(e) => setContributionDate(e.target.value)}
            required
          />
        </div>

        <Input
          label="Note (Optional)"
          placeholder="e.g. December savings transfer"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
        />

        <div className="flex justify-end gap-2">
          {editingContribution ? (
            <Button variant="outline" size="sm" onClick={resetForm} disabled={submitting}>
              Cancel Edit
            </Button>
          ) : null}
          <Button type="submit" size="sm" loading={submitting}>
            {editingContribution ? 'Save Changes' : 'Add Contribution'}
          </Button>
        </div>
      </form>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <h3 className="font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Contribution History
          </h3>
          <span className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
            Total Allocated: {formatINR(goal.currentAmountPaise)}
          </span>
        </div>

        {loadingHistory ? (
          <Loader label="Loading history..." />
        ) : contributions.length === 0 ? (
          <EmptyState
            title="No contributions yet"
            description="Add an allocation above to start building toward this goal."
          />
        ) : (
          <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {contributions.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatINR(item.amountPaise)}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {formatDate(item.contributionDate)}
                    {item.note ? ` • ${item.note}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    aria-label="Edit contribution"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleDelete(item)}
                    aria-label="Delete contribution"
                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
