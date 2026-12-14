import { useState } from 'react';
import Button from '../common/Button';
import ErrorMessage from '../common/ErrorMessage';
import Input from '../common/Input';
import { paiseToInputValue, rupeesToPaise } from '../../utils/currency';

export default function BudgetForm({
  initialData = null,
  defaultMonth,
  expenseCategories = [],
  onSubmit,
  onCancel,
}) {
  const isEditing = Boolean(initialData);

  const [categoryId, setCategoryId] = useState(
    initialData?.categoryId ? String(initialData.categoryId) : ''
  );
  const [month, setMonth] = useState(initialData?.month || defaultMonth);
  const [limitInput, setLimitInput] = useState(
    initialData ? paiseToInputValue(initialData.limitPaise) : ''
  );
  const [warningInput, setWarningInput] = useState(
    initialData?.warningThresholdPct ? String(initialData.warningThresholdPct) : ''
  );
  const [criticalInput, setCriticalInput] = useState(
    initialData?.criticalThresholdPct ? String(initialData.criticalThresholdPct) : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const limitPaise = rupeesToPaise(limitInput);
    if (!limitPaise) {
      setError('Please enter a valid positive INR budget amount.');
      return;
    }

    const warningPct = warningInput.trim() === '' ? null : Number(warningInput);
    const criticalPct = criticalInput.trim() === '' ? null : Number(criticalInput);

    if (
      warningPct !== null &&
      (!Number.isInteger(warningPct) || warningPct < 1 || warningPct > 99)
    ) {
      setError('Warning threshold must be an integer between 1 and 99.');
      return;
    }
    if (
      criticalPct !== null &&
      (!Number.isInteger(criticalPct) || criticalPct < 1 || criticalPct > 100)
    ) {
      setError('Critical threshold must be an integer between 1 and 100.');
      return;
    }
    if (warningPct !== null && criticalPct !== null && warningPct >= criticalPct) {
      setError('Warning threshold must be lower than critical threshold.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        ...(isEditing ? {} : { categoryId: categoryId === '' ? null : Number(categoryId), month }),
        limitPaise,
        warningThresholdPct: warningPct,
        criticalThresholdPct: criticalPct,
      });
    } catch (err) {
      setError(err.message || 'Failed to save budget.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <ErrorMessage title="Validation Error" message={error} /> : null}

      {!isEditing ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="budget-category"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Budget Scope / Category
            </label>
            <select
              id="budget-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">Overall Monthly Budget</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            required
          />
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-800 dark:bg-slate-800/60">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {initialData.categoryName}
          </span>{' '}
          <span className="text-slate-500 dark:text-slate-400">({initialData.month})</span>
        </div>
      )}

      <Input
        label="Monthly Limit (₹)"
        type="text"
        inputMode="decimal"
        placeholder="e.g. 5000"
        value={limitInput}
        onChange={(e) => setLimitInput(e.target.value)}
        required
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Warning Alert % (Optional)"
          type="number"
          min="1"
          max="99"
          placeholder="Default (e.g. 75)"
          value={warningInput}
          onChange={(e) => setWarningInput(e.target.value)}
        />
        <Input
          label="Critical Alert % (Optional)"
          type="number"
          min="2"
          max="100"
          placeholder="Default (e.g. 90)"
          value={criticalInput}
          onChange={(e) => setCriticalInput(e.target.value)}
        />
      </div>

      <div className="flex justify-end gap-3 pt-2">
        {onCancel ? (
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={submitting}>
          {isEditing ? 'Update Budget' : 'Create Budget'}
        </Button>
      </div>
    </form>
  );
}
