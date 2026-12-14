import { useState } from 'react';
import Button from '../common/Button';
import ErrorMessage from '../common/ErrorMessage';
import Input from '../common/Input';
import { budgetRupeesToPaise, paiseToInputValue, rupeesToPaise } from '../../utils/currency';

const GOAL_TEMPLATES = [
  'Laptop',
  'Education',
  'Emergency fund',
  'Travel',
  'Personal purchase',
];

export default function GoalForm({ initialData = null, onSubmit, onCancel }) {
  const isEditing = Boolean(initialData);

  const [name, setName] = useState(initialData?.name || '');
  const [targetInput, setTargetInput] = useState(
    initialData ? paiseToInputValue(initialData.targetAmountPaise) : ''
  );
  const [initialAmountInput, setInitialAmountInput] = useState('');
  const [targetDate, setTargetDate] = useState(initialData?.targetDate || '');
  const [description, setDescription] = useState(initialData?.description || '');
  const [status, setStatus] = useState(initialData?.status || 'active');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('Goal name is required.');
      return;
    }

    const targetAmountPaise = rupeesToPaise(targetInput);
    if (!targetAmountPaise) {
      setError('Target amount must be a valid positive INR value.');
      return;
    }

    let currentAmountPaise = 0;
    if (!isEditing && initialAmountInput.trim() !== '') {
      const parsed = budgetRupeesToPaise(initialAmountInput);
      if (parsed === null) {
        setError('Initial allocated amount must be a valid non-negative INR value.');
        return;
      }
      currentAmountPaise = parsed;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        targetAmountPaise,
        ...(!isEditing ? { currentAmountPaise } : {}),
        targetDate: targetDate || null,
        description: description.trim(),
        status,
      });
    } catch (err) {
      setError(err.message || 'Failed to save savings goal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <ErrorMessage title="Validation Error" message={error} /> : null}

      {!isEditing ? (
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            Quick templates:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {GOAL_TEMPLATES.map((template) => (
              <button
                key={template}
                type="button"
                onClick={() => setName(template)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-teal-950/40"
              >
                {template}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <Input
        label="Goal Name"
        placeholder="e.g. Emergency fund or Laptop"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        required
      />

      <div className={`grid grid-cols-1 gap-4 ${!isEditing ? 'sm:grid-cols-2' : ''}`}>
        <Input
          label="Target Amount (₹)"
          type="text"
          inputMode="decimal"
          placeholder="e.g. 75000"
          value={targetInput}
          onChange={(e) => setTargetInput(e.target.value)}
          required
        />

        {!isEditing ? (
          <Input
            label="Initial Allocation (₹)"
            type="text"
            inputMode="decimal"
            placeholder="0.00 (optional)"
            value={initialAmountInput}
            onChange={(e) => setInitialAmountInput(e.target.value)}
          />
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Target Date (Optional)"
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
        />

        <div className="space-y-1.5">
          <label
            htmlFor="goal-status"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Status
          </label>
          <select
            id="goal-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>

      <Input
        label="Description (Optional)"
        placeholder="Notes about this savings milestone"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={240}
      />

      <div className="flex justify-end gap-3 pt-2">
        {onCancel ? (
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={submitting}>
          {isEditing ? 'Update Goal' : 'Create Goal'}
        </Button>
      </div>
    </form>
  );
}
