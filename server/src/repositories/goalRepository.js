import { getDatabase } from '../config/database.js';

function recalculateGoalTotals(db, goalId, userId) {
  const sumRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(amount_paise), 0) AS totalPaise
      FROM goal_contributions
      WHERE goal_id = ? AND user_id = ?
      `
    )
    .get(goalId, userId);

  const goal = db
    .prepare(
      `
      SELECT target_amount_paise AS targetAmountPaise, status
      FROM savings_goals
      WHERE id = ? AND user_id = ?
      `
    )
    .get(goalId, userId);

  if (!goal) {
    return;
  }

  const totalPaise = sumRow?.totalPaise || 0;
  let nextStatus = goal.status;
  if (totalPaise >= goal.targetAmountPaise) {
    nextStatus = 'completed';
  } else if (goal.status === 'completed') {
    nextStatus = 'active';
  }

  db.prepare(
    `
    UPDATE savings_goals
    SET current_amount_paise = ?,
        status = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND user_id = ?
    `
  ).run(totalPaise, nextStatus, goalId, userId);
}

export function listSavingsGoalsByUser(userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        g.id,
        g.user_id AS userId,
        g.name,
        g.description,
        g.target_amount_paise AS targetAmountPaise,
        g.current_amount_paise AS currentAmountPaise,
        g.target_date AS targetDate,
        g.status,
        g.created_at AS createdAt,
        g.updated_at AS updatedAt,
        (
          SELECT COUNT(*)
          FROM goal_contributions c
          WHERE c.goal_id = g.id AND c.user_id = g.user_id
        ) AS contributionCount
      FROM savings_goals g
      WHERE g.user_id = ?
      ORDER BY
        CASE g.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
        g.created_at DESC,
        g.id DESC
      `
    )
    .all(userId);
}

export function findGoalByIdForUser(id, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        g.id,
        g.user_id AS userId,
        g.name,
        g.description,
        g.target_amount_paise AS targetAmountPaise,
        g.current_amount_paise AS currentAmountPaise,
        g.target_date AS targetDate,
        g.status,
        g.created_at AS createdAt,
        g.updated_at AS updatedAt,
        (
          SELECT COUNT(*)
          FROM goal_contributions c
          WHERE c.goal_id = g.id AND c.user_id = g.user_id
        ) AS contributionCount
      FROM savings_goals g
      WHERE g.id = ? AND g.user_id = ?
      `
    )
    .get(id, userId);
}

export function findGoalByNameForUser(userId, name) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, name
      FROM savings_goals
      WHERE user_id = ? AND lower(trim(name)) = lower(trim(?))
      `
    )
    .get(userId, name);
}

export function createGoal({
  userId,
  name,
  targetAmountPaise,
  currentAmountPaise = 0,
  targetDate = null,
  description = '',
  status = 'active',
}) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const initialStatus = currentAmountPaise >= targetAmountPaise ? 'completed' : status;
    const result = db
      .prepare(
        `
        INSERT INTO savings_goals (
          user_id, name, description, target_amount_paise, current_amount_paise, target_date, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        `
      )
      .run(
        userId,
        name.trim(),
        description.trim(),
        targetAmountPaise,
        currentAmountPaise,
        targetDate || null,
        initialStatus
      );

    const goalId = Number(result.lastInsertRowid);

    if (currentAmountPaise > 0) {
      const today = new Date().toISOString().slice(0, 10);
      db.prepare(
        `
        INSERT INTO goal_contributions (goal_id, user_id, amount_paise, contribution_date, note)
        VALUES (?, ?, ?, ?, ?)
        `
      ).run(goalId, userId, currentAmountPaise, today, 'Initial allocation');
    }

    return findGoalByIdForUser(goalId, userId);
  });

  return tx();
}

export function updateGoalById(
  id,
  userId,
  { name, targetAmountPaise, targetDate = null, description = '', status }
) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const existing = findGoalByIdForUser(id, userId);
    if (!existing) {
      return null;
    }

    let nextStatus = status || existing.status;
    if (existing.currentAmountPaise >= targetAmountPaise) {
      nextStatus = 'completed';
    } else if (nextStatus === 'completed') {
      nextStatus = 'active';
    }

    db.prepare(
      `
      UPDATE savings_goals
      SET name = ?,
          description = ?,
          target_amount_paise = ?,
          target_date = ?,
          status = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    ).run(
      name.trim(),
      description.trim(),
      targetAmountPaise,
      targetDate || null,
      nextStatus,
      id,
      userId
    );

    return findGoalByIdForUser(id, userId);
  });

  return tx();
}

export function deleteGoalById(id, userId) {
  const db = getDatabase();
  const result = db
    .prepare('DELETE FROM savings_goals WHERE id = ? AND user_id = ?')
    .run(id, userId);
  return result.changes > 0;
}

export function listContributionsByGoal(goalId, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        id,
        goal_id AS goalId,
        user_id AS userId,
        amount_paise AS amountPaise,
        contribution_date AS contributionDate,
        note,
        created_at AS createdAt
      FROM goal_contributions
      WHERE goal_id = ? AND user_id = ?
      ORDER BY contribution_date DESC, id DESC
      `
    )
    .all(goalId, userId);
}

export function findContributionByIdForUser(contributionId, goalId, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        id,
        goal_id AS goalId,
        user_id AS userId,
        amount_paise AS amountPaise,
        contribution_date AS contributionDate,
        note,
        created_at AS createdAt
      FROM goal_contributions
      WHERE id = ? AND goal_id = ? AND user_id = ?
      `
    )
    .get(contributionId, goalId, userId);
}

export function createContribution({ goalId, userId, amountPaise, contributionDate, note = '' }) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
        INSERT INTO goal_contributions (goal_id, user_id, amount_paise, contribution_date, note)
        VALUES (?, ?, ?, ?, ?)
        `
      )
      .run(goalId, userId, amountPaise, contributionDate, note.trim());

    recalculateGoalTotals(db, goalId, userId);

    return {
      contribution: findContributionByIdForUser(Number(result.lastInsertRowid), goalId, userId),
      goal: findGoalByIdForUser(goalId, userId),
    };
  });

  return tx();
}

export function updateContributionById(
  contributionId,
  goalId,
  userId,
  { amountPaise, contributionDate, note = '' }
) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
        UPDATE goal_contributions
        SET amount_paise = ?,
            contribution_date = ?,
            note = ?
        WHERE id = ? AND goal_id = ? AND user_id = ?
        `
      )
      .run(amountPaise, contributionDate, note.trim(), contributionId, goalId, userId);

    if (result.changes === 0) {
      return null;
    }

    recalculateGoalTotals(db, goalId, userId);

    return {
      contribution: findContributionByIdForUser(contributionId, goalId, userId),
      goal: findGoalByIdForUser(goalId, userId),
    };
  });

  return tx();
}

export function deleteContributionById(contributionId, goalId, userId) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
        DELETE FROM goal_contributions
        WHERE id = ? AND goal_id = ? AND user_id = ?
        `
      )
      .run(contributionId, goalId, userId);

    if (result.changes === 0) {
      return null;
    }

    recalculateGoalTotals(db, goalId, userId);
    return {
      deleted: true,
      id: contributionId,
      goal: findGoalByIdForUser(goalId, userId),
    };
  });

  return tx();
}
