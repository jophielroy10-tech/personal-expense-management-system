import { AppError } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import {
  addContributionToGoal,
  addGoal,
  editGoal,
  editGoalContribution,
  getGoalDetails,
  listGoals,
  removeGoal,
  removeGoalContribution,
} from '../services/goalService.js';
import {
  validateContributionPayload,
  validateCreateGoalPayload,
  validateUpdateGoalPayload,
} from '../validators/goalValidator.js';

function parsePositiveId(rawId, label = 'ID') {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
  return id;
}

export function getGoals(req, res) {
  const data = listGoals(req.user.id);
  res.json({
    success: true,
    data,
  });
}

export function getGoalById(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const data = getGoalDetails(goalId, req.user.id);
  res.json({
    success: true,
    data,
  });
}

export function createGoal(req, res) {
  const payload = validateCreateGoalPayload(req.body);
  const data = addGoal(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'GOAL_CREATED',
    category: 'goal',
    details: `Created goal "${data.name}" (Target ₹${(data.targetAmountPaise / 100).toFixed(2)})`,
    req,
  });
  res.status(201).json({
    success: true,
    data,
  });
}

export function updateGoal(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const payload = validateUpdateGoalPayload(req.body);
  const data = editGoal(goalId, req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'GOAL_UPDATED',
    category: 'goal',
    details: `Updated goal "${data.name}"`,
    req,
  });
  res.json({
    success: true,
    data,
  });
}

export function deleteGoal(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const data = removeGoal(goalId, req.user.id);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'GOAL_DELETED',
    category: 'goal',
    details: `Deleted goal #${goalId}`,
    req,
  });
  res.json({
    success: true,
    data,
  });
}

export function addGoalContribution(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const payload = validateContributionPayload(req.body);
  const data = addContributionToGoal(goalId, req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'GOAL_CONTRIBUTION_ADDED',
    category: 'goal',
    details: `Contributed ₹${(payload.amountPaise / 100).toFixed(2)} to goal #${goalId}`,
    req,
  });
  res.status(201).json({
    success: true,
    data,
  });
}

export function updateGoalContribution(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const contributionId = parsePositiveId(req.params.contributionId, 'contribution ID');
  const payload = validateContributionPayload(req.body);
  const data = editGoalContribution(goalId, contributionId, req.user.id, payload);
  res.json({
    success: true,
    data,
  });
}

export function deleteGoalContribution(req, res) {
  const goalId = parsePositiveId(req.params.id, 'goal ID');
  const contributionId = parsePositiveId(req.params.contributionId, 'contribution ID');
  const data = removeGoalContribution(goalId, contributionId, req.user.id);
  res.json({
    success: true,
    data,
  });
}
