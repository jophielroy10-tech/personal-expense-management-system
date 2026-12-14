import { AppError } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import {
  addCategory,
  addUserTransaction,
  editUserTransaction,
  getCategories,
  listUserTransactions,
  removeUserTransaction,
} from '../services/transactionService.js';
import {
  validateCategoryPayload,
  validateTransactionPayload,
  validateTransactionQuery,
} from '../validators/transactionValidator.js';

function parsePositiveId(rawId) {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError('Invalid transaction ID.', 400, 'INVALID_ID');
  }
  return id;
}

export function listTransactions(req, res) {
  const query = validateTransactionQuery(req.query);
  const data = listUserTransactions(req.user.id, query);
  res.json({
    success: true,
    data,
  });
}

export function createTransaction(req, res) {
  const payload = validateTransactionPayload(req.body);
  const transaction = addUserTransaction(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'TRANSACTION_CREATED',
    category: 'transaction',
    details: `Added ${transaction.type} ₹${(transaction.amountPaise / 100).toFixed(2)} (${transaction.categoryName || 'Category'})`,
    req,
  });
  res.status(201).json({
    success: true,
    data: transaction,
  });
}

export function updateTransaction(req, res) {
  const id = parsePositiveId(req.params.id);
  const payload = validateTransactionPayload(req.body);
  const transaction = editUserTransaction(id, req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'TRANSACTION_UPDATED',
    category: 'transaction',
    details: `Updated transaction #${id} (${transaction.type} ₹${(transaction.amountPaise / 100).toFixed(2)})`,
    req,
  });
  res.json({
    success: true,
    data: transaction,
  });
}

export function deleteTransaction(req, res) {
  const id = parsePositiveId(req.params.id);
  const result = removeUserTransaction(id, req.user.id);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'TRANSACTION_DELETED',
    category: 'transaction',
    details: `Deleted transaction #${id}`,
    req,
  });
  res.json({
    success: true,
    data: result,
  });
}

export function listCategories(req, res) {
  const type = req.query.type || null;
  const categories = getCategories(req.user.id, type);
  res.json({
    success: true,
    data: categories,
  });
}

export function createCategory(req, res) {
  const payload = validateCategoryPayload(req.body);
  const category = addCategory(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'CATEGORY_CREATED',
    category: 'transaction',
    details: `Created ${category.type} category "${category.name}"`,
    req,
  });
  res.status(201).json({
    success: true,
    data: category,
  });
}
