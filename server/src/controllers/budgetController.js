import { AppError } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import {
  addMonthlyBudget,
  editMonthlyBudget,
  getMonthlyBudgetOverview,
  listBudgets,
  removeMonthlyBudget,
  setBudgetThresholds,
  setOverallMonthlyBudget,
} from '../services/budgetService.js';
import {
  validateCreateBudgetPayload,
  validateMonthlyBudgetPayload,
  validateThresholdSettingsPayload,
  validateUpdateBudgetPayload,
} from '../validators/budgetValidator.js';

function parsePositiveId(rawId) {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError('Invalid budget ID.', 400, 'INVALID_ID');
  }
  return id;
}

export function getBudgets(req, res) {
  const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : null;
  const data = listBudgets(req.user.id, month);
  res.json({
    success: true,
    data,
  });
}

export function createBudget(req, res) {
  const payload = validateCreateBudgetPayload(req.body);
  const data = addMonthlyBudget(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'BUDGET_CREATED',
    category: 'budget',
    details: `Created budget for ${data.month} (${data.categoryName || 'Overall'}): ₹${(data.limitPaise / 100).toFixed(2)}`,
    req,
  });
  res.status(201).json({
    success: true,
    data,
  });
}

export function updateBudget(req, res) {
  const id = parsePositiveId(req.params.id);
  const payload = validateUpdateBudgetPayload(req.body);
  const data = editMonthlyBudget(id, req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'BUDGET_UPDATED',
    category: 'budget',
    details: `Updated budget #${id} to ₹${(data.limitPaise / 100).toFixed(2)}`,
    req,
  });
  res.json({
    success: true,
    data,
  });
}

export function deleteBudget(req, res) {
  const id = parsePositiveId(req.params.id);
  const data = removeMonthlyBudget(id, req.user.id);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'BUDGET_DELETED',
    category: 'budget',
    details: `Deleted budget #${id}`,
    req,
  });
  res.json({
    success: true,
    data,
  });
}

export function getMonthlyBudget(req, res) {
  const month = typeof req.query.month === 'string' ? req.query.month : null;
  const data = getMonthlyBudgetOverview(req.user.id, month);
  res.json({
    success: true,
    data,
  });
}

export function updateMonthlyBudget(req, res) {
  const payload = validateMonthlyBudgetPayload(req.body);
  const data = setOverallMonthlyBudget(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'MONTHLY_BUDGET_UPDATED',
    category: 'budget',
    details: `Updated overall budget for ${data.month} to ₹${(data.limitPaise / 100).toFixed(2)}`,
    req,
  });
  res.json({
    success: true,
    data,
  });
}

export function updateBudgetThresholds(req, res) {
  const payload = validateThresholdSettingsPayload(req.body);
  const data = setBudgetThresholds(req.user.id, payload);
  res.json({
    success: true,
    data,
  });
}
