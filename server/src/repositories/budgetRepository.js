import { getDatabase } from '../config/database.js';

export function getMonthlyBudgetLimit(userId, month) {
  const db = getDatabase();

  const overallRow = db
    .prepare(
      `
      SELECT limit_paise AS limitPaise
      FROM monthly_budgets
      WHERE user_id = ? AND month = ? AND category_id IS NULL
      `
    )
    .get(userId, month);

  if (overallRow) {
    return overallRow.limitPaise;
  }

  const categorySumRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(limit_paise), 0) AS totalLimitPaise, COUNT(*) AS rowCount
      FROM monthly_budgets
      WHERE user_id = ? AND month = ? AND category_id IS NOT NULL
      `
    )
    .get(userId, month);

  if (categorySumRow && categorySumRow.rowCount > 0) {
    return categorySumRow.totalLimitPaise;
  }

  return 0;
}

export function upsertOverallMonthlyBudget(userId, month, limitPaise) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const existing = db
      .prepare(
        `
        SELECT id FROM monthly_budgets
        WHERE user_id = ? AND month = ? AND category_id IS NULL
        `
      )
      .get(userId, month);

    if (existing) {
      db.prepare(
        `
        UPDATE monthly_budgets
        SET limit_paise = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
        `
      ).run(limitPaise, existing.id);
    } else {
      db.prepare(
        `
        INSERT INTO monthly_budgets (user_id, category_id, month, limit_paise)
        VALUES (?, NULL, ?, ?)
        `
      ).run(userId, month, limitPaise);
    }

    db.prepare(
      `
      UPDATE app_settings
      SET monthly_budget_limit_paise = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE user_id = ?
      `
    ).run(limitPaise, userId);

    return getMonthlyBudgetLimit(userId, month);
  });

  return tx();
}

export function listBudgetsWithSpending(userId, month) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        b.id,
        b.user_id AS userId,
        b.category_id AS categoryId,
        COALESCE(c.name, 'Overall Monthly Budget') AS categoryName,
        COALESCE(c.color, '#0d9488') AS categoryColor,
        b.month,
        b.limit_paise AS limitPaise,
        b.warning_threshold_pct AS warningThresholdPct,
        b.critical_threshold_pct AS criticalThresholdPct,
        b.created_at AS createdAt,
        b.updated_at AS updatedAt,
        COALESCE((
          SELECT SUM(t.amount_paise)
          FROM transactions t
          WHERE t.user_id = b.user_id
            AND t.type = 'expense'
            AND substr(t.transaction_date, 1, 7) = b.month
            AND (b.category_id IS NULL OR t.category_id = b.category_id)
        ), 0) AS spentPaise
      FROM monthly_budgets b
      LEFT JOIN categories c ON c.id = b.category_id
      WHERE b.user_id = ? AND b.month = ?
      ORDER BY CASE WHEN b.category_id IS NULL THEN 0 ELSE 1 END, categoryName COLLATE NOCASE ASC
      `
    )
    .all(userId, month);
}

export function findBudgetByIdForUser(id, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        b.id,
        b.user_id AS userId,
        b.category_id AS categoryId,
        COALESCE(c.name, 'Overall Monthly Budget') AS categoryName,
        COALESCE(c.color, '#0d9488') AS categoryColor,
        b.month,
        b.limit_paise AS limitPaise,
        b.warning_threshold_pct AS warningThresholdPct,
        b.critical_threshold_pct AS criticalThresholdPct,
        b.created_at AS createdAt,
        b.updated_at AS updatedAt
      FROM monthly_budgets b
      LEFT JOIN categories c ON c.id = b.category_id
      WHERE b.id = ? AND b.user_id = ?
      `
    )
    .get(id, userId);
}

export function findBudgetByMonthAndCategory(userId, month, categoryId) {
  const db = getDatabase();
  if (categoryId === null || categoryId === undefined) {
    return db
      .prepare(
        `
        SELECT id FROM monthly_budgets
        WHERE user_id = ? AND month = ? AND category_id IS NULL
        `
      )
      .get(userId, month);
  }
  return db
    .prepare(
      `
      SELECT id FROM monthly_budgets
      WHERE user_id = ? AND month = ? AND category_id = ?
      `
    )
    .get(userId, month, categoryId);
}

export function createBudget({
  userId,
  categoryId = null,
  month,
  limitPaise,
  warningThresholdPct = null,
  criticalThresholdPct = null,
}) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      INSERT INTO monthly_budgets (
        user_id, category_id, month, limit_paise, warning_threshold_pct, critical_threshold_pct
      )
      VALUES (?, ?, ?, ?, ?, ?)
      `
    )
    .run(userId, categoryId, month, limitPaise, warningThresholdPct, criticalThresholdPct);

  return findBudgetByIdForUser(Number(result.lastInsertRowid), userId);
}

export function updateBudgetById(
  id,
  userId,
  { limitPaise, warningThresholdPct = null, criticalThresholdPct = null }
) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      UPDATE monthly_budgets
      SET limit_paise = ?,
          warning_threshold_pct = ?,
          critical_threshold_pct = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    )
    .run(limitPaise, warningThresholdPct, criticalThresholdPct, id, userId);

  if (result.changes === 0) {
    return null;
  }
  return findBudgetByIdForUser(id, userId);
}

export function deleteBudgetById(id, userId) {
  const db = getDatabase();
  const result = db
    .prepare('DELETE FROM monthly_budgets WHERE id = ? AND user_id = ?')
    .run(id, userId);
  return result.changes > 0;
}
