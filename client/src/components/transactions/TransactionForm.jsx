import { useEffect, useMemo, useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import Button from '../common/Button';
import Input from '../common/Input';
import ErrorMessage from '../common/ErrorMessage';
import { paiseToInputValue, rupeesToPaise } from '../../utils/currency';
import { getTodayISO } from '../../utils/date';

const PAYMENT_METHODS = [
  'UPI',
  'Cash',
  'Debit card',
  'Credit card',
  'Bank transfer',
  'Other',
];

export default function TransactionForm({
  initialData = null,
  defaultType = 'expense',
  lockType = false,
  categories = [],
  onCreateCategory = null,
  onSubmit,
  onCancel,
}) {
  const isEditing = Boolean(initialData);

  const [type, setType] = useState(initialData?.type || defaultType);
  const [amountInput, setAmountInput] = useState(
    initialData ? paiseToInputValue(initialData.amountPaise) : ''
  );
  const [categoryId, setCategoryId] = useState(initialData?.categoryId ? String(initialData.categoryId) : '');
  const [paymentMethod, setPaymentMethod] = useState(initialData?.paymentMethod || 'UPI');
  const [transactionDate, setTransactionDate] = useState(
    initialData?.transactionDate || getTodayISO()
  );
  const [description, setDescription] = useState(initialData?.description || '');

  const [showCustomCategory, setShowCustomCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  useEffect(() => {
    if (filteredCategories.length === 0) {
      setCategoryId('');
      return;
    }
    const stillValid = filteredCategories.some((c) => String(c.id) === String(categoryId));
    if (!stillValid) {
      setCategoryId(String(filteredCategories[0].id));
    }
  }, [filteredCategories, categoryId]);

  const handleAddCustomCategory = async () => {
    if (!onCreateCategory) return;
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setError('Enter a name for the custom category.');
      return;
    }

    setAddingCategory(true);
    setError('');
    try {
      const created = await onCreateCategory({ name: trimmed, type });
      setCategoryId(String(created.id));
      setNewCategoryName('');
      setShowCustomCategory(false);
    } catch (err) {
      setError(err.message || 'Could not create custom category.');
    } finally {
      setAddingCategory(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const amountPaise = rupeesToPaise(amountInput);
    if (!amountPaise) {
      setError('Please enter a valid positive INR amount (up to 2 decimal places).');
      return;
    }

    if (!categoryId) {
      setError('Please select a category.');
      return;
    }

    if (!transactionDate) {
      setError('Please choose a valid transaction date.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        type,
        amountPaise,
        categoryId: Number(categoryId),
        description: description.trim(),
        paymentMethod,
        transactionDate,
      });
    } catch (err) {
      setError(err.message || 'Failed to save transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <ErrorMessage title="Validation Error" message={error} /> : null}

      {!lockType ? (
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Transaction Type
          </span>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-800/70">
            {['expense', 'income'].map((itemType) => {
              const active = type === itemType;
              return (
                <button
                  key={itemType}
                  type="button"
                  onClick={() => setType(itemType)}
                  className={`rounded-lg py-2 text-sm font-semibold capitalize transition-colors ${
                    active
                      ? itemType === 'income'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {itemType}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Amount (₹)"
          type="text"
          inputMode="decimal"
          placeholder="0.00"
          value={amountInput}
          onChange={(e) => setAmountInput(e.target.value)}
          helperText="Enter amount in INR (e.g. 1250 or 499.50)"
          required
        />

        <Input
          label="Transaction Date"
          type="date"
          value={transactionDate}
          onChange={(e) => setTransactionDate(e.target.value)}
          required
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="tx-category"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Category
          </label>
          {onCreateCategory ? (
            <button
              type="button"
              onClick={() => setShowCustomCategory((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
            >
              <Plus className="h-3.5 w-3.5" />
              {showCustomCategory ? 'Cancel custom' : 'Custom category'}
            </button>
          ) : null}
        </div>

        <select
          id="tx-category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          required
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          {filteredCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>

        {showCustomCategory ? (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/50">
            <Input
              placeholder={`New ${type} category name`}
              leftIcon={Tag}
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              containerClassName="flex-1"
            />
            <Button
              size="sm"
              onClick={handleAddCustomCategory}
              loading={addingCategory}
            >
              Save
            </Button>
          </div>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="tx-payment-method"
          className="block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          Payment Method
        </label>
        <select
          id="tx-payment-method"
          value={paymentMethod}
          onChange={(e) => setPaymentMethod(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
      </div>

      <Input
        label="Description"
        type="text"
        placeholder={type === 'income' ? 'e.g. Monthly salary or client invoice' : 'e.g. Grocery store or electricity bill'}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={240}
      />

      <div className="flex items-center justify-end gap-3 pt-2">
        {onCancel ? (
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={submitting}>
          {isEditing ? 'Update Transaction' : `Add ${type === 'income' ? 'Income' : 'Expense'}`}
        </Button>
      </div>
    </form>
  );
}
