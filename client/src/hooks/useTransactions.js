import { useCallback, useEffect, useState } from 'react';
import {
  createCategory,
  createTransaction,
  deleteTransaction,
  getCategories,
  getTransactions,
  updateTransaction,
} from '../services/api';

export function useTransactions(initialFilters = {}) {
  const [filters, setFilters] = useState({
    type: initialFilters.type || '',
    categoryId: initialFilters.categoryId || '',
    paymentMethod: initialFilters.paymentMethod || '',
    search: initialFilters.search || '',
    preset: initialFilters.preset || 'this_month',
    startDate: initialFilters.startDate || '',
    endDate: initialFilters.endDate || '',
    page: 1,
    limit: 50,
  });

  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [summary, setSummary] = useState({
    totalIncomePaise: 0,
    totalExpensesPaise: 0,
    transactionCount: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    totalCount: 0,
    totalPages: 1,
  });
  const [dateRange, setDateRange] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadCategories = useCallback(async () => {
    const res = await getCategories(initialFilters.type || null);
    setCategories(res.data || []);
  }, [initialFilters.type]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [txRes, catRes] = await Promise.all([
        getTransactions(filters),
        getCategories(initialFilters.type || null),
      ]);

      setTransactions(txRes.data?.items || []);
      setSummary(
        txRes.data?.summary || {
          totalIncomePaise: 0,
          totalExpensesPaise: 0,
          transactionCount: 0,
        }
      );
      setPagination(
        txRes.data?.pagination || {
          page: 1,
          limit: 50,
          totalCount: 0,
          totalPages: 1,
        }
      );
      setDateRange(txRes.data?.dateRange || null);
      setCategories(catRes.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load transactions.');
    } finally {
      setLoading(false);
    }
  }, [filters, initialFilters.type]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const addEntry = async (payload) => {
    const res = await createTransaction(payload);
    await loadTransactions();
    return res.data;
  };

  const editEntry = async (id, payload) => {
    const res = await updateTransaction(id, payload);
    await loadTransactions();
    return res.data;
  };

  const removeEntry = async (id) => {
    await deleteTransaction(id);
    await loadTransactions();
  };

  const addCustomCategory = async (payload) => {
    const res = await createCategory(payload);
    await loadCategories();
    return res.data;
  };

  return {
    filters,
    setFilters,
    transactions,
    categories,
    summary,
    pagination,
    dateRange,
    loading,
    error,
    reload: loadTransactions,
    addEntry,
    editEntry,
    removeEntry,
    addCustomCategory,
  };
}
