import { AppError } from '../middleware/errorMiddleware.js';
import {
  createCategoryForUser,
  findCategoryByIdForUser,
  findCategoryByNameAndType,
  listCategoriesByUser,
} from '../repositories/categoryRepository.js';
import {
  countTransactions,
  createTransaction,
  deleteTransaction,
  findTransactionByIdForUser,
  findTransactions,
  getSummaryTotals,
  updateTransaction,
} from '../repositories/transactionRepository.js';
import { resolveDateRange } from '../utils/dateUtils.js';

export function getCategories(userId, type = null) {
  if (type && type !== 'income' && type !== 'expense') {
    throw new AppError('Category type filter must be income or expense.', 400, 'VALIDATION_ERROR');
  }
  return listCategoriesByUser(userId, type);
}

export function addCategory(userId, { name, type, color }) {
  const existing = findCategoryByNameAndType(userId, type, name);
  if (existing) {
    throw new AppError(
      `Category "${existing.name}" already exists for ${type}.`,
      409,
      'DUPLICATE_CATEGORY'
    );
  }

  const defaultColor = type === 'income' ? '#0d9488' : '#64748b';
  return createCategoryForUser({
    userId,
    name,
    type,
    color: color || defaultColor,
  });
}

function validateCategoryMatchesTransactionType(categoryId, type, userId) {
  const category = findCategoryByIdForUser(categoryId, userId);
  if (!category) {
    throw new AppError('Selected category does not exist.', 404, 'CATEGORY_NOT_FOUND');
  }
  if (category.type !== type) {
    throw new AppError(
      `Category "${category.name}" belongs to ${category.type} and cannot be used for ${type}.`,
      400,
      'CATEGORY_TYPE_MISMATCH'
    );
  }
  return category;
}

export function listUserTransactions(userId, query) {
  const dateRange = resolveDateRange(query.preset, query.startDate, query.endDate);
  const limit = query.limit || 50;
  const page = query.page || 1;
  const offset = (page - 1) * limit;

  const filterParams = {
    userId,
    type: query.type,
    categoryId: query.categoryId,
    paymentMethod: query.paymentMethod,
    search: query.search,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  };

  const items = findTransactions({ ...filterParams, limit, offset });
  const totalCount = countTransactions(filterParams);
  const summary = getSummaryTotals(filterParams);

  return {
    items,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    },
    dateRange,
    summary,
  };
}

export function addUserTransaction(userId, payload) {
  validateCategoryMatchesTransactionType(payload.categoryId, payload.type, userId);

  return createTransaction({
    userId,
    categoryId: payload.categoryId,
    type: payload.type,
    amountPaise: payload.amountPaise,
    description: payload.description || '',
    paymentMethod: payload.paymentMethod,
    transactionDate: payload.transactionDate,
    sourceType: payload.sourceType || 'manual',
    sourceDocumentId: payload.sourceDocumentId ?? null,
    extractionConfidence: payload.extractionConfidence ?? null,
    referenceNumber: payload.referenceNumber || null,
    verificationStatus: payload.verificationStatus || 'manual',
  });
}

export function editUserTransaction(transactionId, userId, payload) {
  const existing = findTransactionByIdForUser(transactionId, userId);
  if (!existing) {
    throw new AppError('Transaction not found.', 404, 'TRANSACTION_NOT_FOUND');
  }

  validateCategoryMatchesTransactionType(payload.categoryId, payload.type, userId);

  return updateTransaction(transactionId, userId, {
    categoryId: payload.categoryId,
    type: payload.type,
    amountPaise: payload.amountPaise,
    description: payload.description || '',
    paymentMethod: payload.paymentMethod,
    transactionDate: payload.transactionDate,
  });
}

export function removeUserTransaction(transactionId, userId) {
  const deleted = deleteTransaction(transactionId, userId);
  if (!deleted) {
    throw new AppError('Transaction not found.', 404, 'TRANSACTION_NOT_FOUND');
  }
  return { deleted: true, id: transactionId };
}
