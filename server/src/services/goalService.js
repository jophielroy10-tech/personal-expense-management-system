import { AppError } from '../middleware/errorMiddleware.js';
import {
  createContribution,
  createGoal,
  deleteContributionById,
  deleteGoalById,
  findContributionByIdForUser,
  findGoalByIdForUser,
  findGoalByNameForUser,
  listContributionsByGoal,
  listSavingsGoalsByUser,
  updateContributionById,
  updateGoalById,
} from '../repositories/goalRepository.js';

function enrichGoal(goal) {
  const target = goal.targetAmountPaise || 0;
  const current = goal.currentAmountPaise || 0;
  const progressPct =
    target > 0 ? Math.min(100, Number(((current / target) * 100).toFixed(1))) : 0;

  return {
    ...goal,
    progressPct,
    remainingAmountPaise: Math.max(0, target - current),
  };
}

export function listGoals(userId) {
  const rawGoals = listSavingsGoalsByUser(userId);
  const goals = rawGoals.map(enrichGoal);

  const summary = {
    totalGoals: goals.length,
    activeCount: goals.filter((g) => g.status === 'active').length,
    completedCount: goals.filter((g) => g.status === 'completed').length,
    totalTargetPaise: goals.reduce((sum, g) => sum + g.targetAmountPaise, 0),
    totalAllocatedPaise: goals.reduce((sum, g) => sum + g.currentAmountPaise, 0),
  };

  return {
    summary,
    goals,
  };
}

export function getGoalDetails(goalId, userId) {
  const goal = findGoalByIdForUser(goalId, userId);
  if (!goal) {
    throw new AppError('Savings goal not found.', 404, 'GOAL_NOT_FOUND');
  }
  const contributions = listContributionsByGoal(goalId, userId);
  return {
    goal: enrichGoal(goal),
    contributions,
  };
}

export function addGoal(userId, payload) {
  const existing = findGoalByNameForUser(userId, payload.name);
  if (existing) {
    throw new AppError(
      `A savings goal named "${existing.name}" already exists.`,
      409,
      'DUPLICATE_GOAL'
    );
  }

  const created = createGoal({
    userId,
    name: payload.name,
    targetAmountPaise: payload.targetAmountPaise,
    currentAmountPaise: payload.currentAmountPaise || 0,
    targetDate: payload.targetDate || null,
    description: payload.description || '',
    status: payload.status || 'active',
  });

  return enrichGoal(created);
}

export function editGoal(goalId, userId, payload) {
  const existing = findGoalByIdForUser(goalId, userId);
  if (!existing) {
    throw new AppError('Savings goal not found.', 404, 'GOAL_NOT_FOUND');
  }

  const nameMatch = findGoalByNameForUser(userId, payload.name);
  if (nameMatch && nameMatch.id !== goalId) {
    throw new AppError(
      `Another savings goal named "${nameMatch.name}" already exists.`,
      409,
      'DUPLICATE_GOAL'
    );
  }

  const updated = updateGoalById(goalId, userId, payload);
  return enrichGoal(updated);
}

export function removeGoal(goalId, userId) {
  const deleted = deleteGoalById(goalId, userId);
  if (!deleted) {
    throw new AppError('Savings goal not found.', 404, 'GOAL_NOT_FOUND');
  }
  return { deleted: true, id: goalId };
}

export function addContributionToGoal(goalId, userId, payload) {
  const goal = findGoalByIdForUser(goalId, userId);
  if (!goal) {
    throw new AppError('Savings goal not found.', 404, 'GOAL_NOT_FOUND');
  }

  const result = createContribution({
    goalId,
    userId,
    amountPaise: payload.amountPaise,
    contributionDate: payload.contributionDate,
    note: payload.note || '',
  });

  return {
    contribution: result.contribution,
    goal: enrichGoal(result.goal),
  };
}

export function editGoalContribution(goalId, contributionId, userId, payload) {
  const existing = findContributionByIdForUser(contributionId, goalId, userId);
  if (!existing) {
    throw new AppError('Contribution record not found.', 404, 'CONTRIBUTION_NOT_FOUND');
  }

  const result = updateContributionById(contributionId, goalId, userId, {
    amountPaise: payload.amountPaise,
    contributionDate: payload.contributionDate,
    note: payload.note || '',
  });

  return {
    contribution: result.contribution,
    goal: enrichGoal(result.goal),
  };
}

export function removeGoalContribution(goalId, contributionId, userId) {
  const existing = findContributionByIdForUser(contributionId, goalId, userId);
  if (!existing) {
    throw new AppError('Contribution record not found.', 404, 'CONTRIBUTION_NOT_FOUND');
  }

  const result = deleteContributionById(contributionId, goalId, userId);
  return {
    deleted: true,
    id: contributionId,
    goal: enrichGoal(result.goal),
  };
}
