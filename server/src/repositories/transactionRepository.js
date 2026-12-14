import { getDatabase } from '../config/database.js';

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildFilterWhere({ userId, type, categoryId, paymentMethod, search, startDate, endDate }) {
  const clauses = ['t.user_id = ?'];
  const params = [userId];

  if (type) {
    clauses.push('t.type = ?');
    params.push(type);
  }

  if (categoryId) {
    clauses.push('t.category_id = ?');
    params.push(categoryId);
  }

  if (paymentMethod) {
    clauses.push('t.payment_method = ?');
    params.push(paymentMethod);
  }

  if (startDate) {
    clauses.push('t.transaction_date >= ?');
    params.push(startDate);
  }

  if (endDate) {
    clauses.push('t.transaction_date <= ?');
    params.push(endDate);
  }

  if (search && search.trim()) {
    const pattern = `%${escapeLikePattern(search.trim())}%`;
    clauses.push("(t.description LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR t.payment_method LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern, pattern);
  }

  return {
    whereSql: clauses.join(' AND '),
    params,
  };
}

export function findTransactions(filters) {
  const db = getDatabase();
  const { whereSql, params } = buildFilterWhere(filters);
  const limit = Number(filters.limit) || 50;
  const offset = Number(filters.offset) || 0;

  return db
    .prepare(
      `
      SELECT
        t.id,
        t.user_id AS userId,
        t.category_id AS categoryId,
        c.name AS categoryName,
        c.color AS categoryColor,
        c.icon AS categoryIcon,
        t.type,
        t.amount_paise AS amountPaise,
        t.description,
        t.payment_method AS paymentMethod,
        t.transaction_date AS transactionDate,
        t.source_type AS sourceType,
        t.source_document_id AS sourceDocumentId,
        t.extraction_confidence AS extractionConfidence,
        t.reference_number AS referenceNumber,
        t.verification_status AS verificationStatus,
        t.created_at AS createdAt,
        t.updated_at AS updatedAt
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE ${whereSql}
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT ? OFFSET ?
      `
    )
    .all(...params, limit, offset);
}

export function countTransactions(filters) {
  const db = getDatabase();
  const { whereSql, params } = buildFilterWhere(filters);

  const row = db
    .prepare(
      `
      SELECT COUNT(*) AS count
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE ${whereSql}
      `
    )
    .get(...params);

  return row?.count || 0;
}

export function findTransactionByIdForUser(id, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        t.id,
        t.user_id AS userId,
        t.category_id AS categoryId,
        c.name AS categoryName,
        c.color AS categoryColor,
        c.icon AS categoryIcon,
        t.type,
        t.amount_paise AS amountPaise,
        t.description,
        t.payment_method AS paymentMethod,
        t.transaction_date AS transactionDate,
        t.source_type AS sourceType,
        t.source_document_id AS sourceDocumentId,
        t.extraction_confidence AS extractionConfidence,
        t.reference_number AS referenceNumber,
        t.verification_status AS verificationStatus,
        t.created_at AS createdAt,
        t.updated_at AS updatedAt
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE t.id = ? AND t.user_id = ?
      `
    )
    .get(id, userId);
}

export function createTransaction({
  userId,
  categoryId,
  type,
  amountPaise,
  description,
  paymentMethod,
  transactionDate,
  sourceType = 'manual',
  sourceDocumentId = null,
  extractionConfidence = null,
  referenceNumber = null,
  verificationStatus = 'manual',
}) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      INSERT INTO transactions (
        user_id,
        category_id,
        type,
        amount_paise,
        description,
        payment_method,
        transaction_date,
        source_type,
        source_document_id,
        extraction_confidence,
        reference_number,
        verification_status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(
      userId,
      categoryId,
      type,
      amountPaise,
      description,
      paymentMethod,
      transactionDate,
      sourceType,
      sourceDocumentId,
      extractionConfidence,
      referenceNumber,
      verificationStatus
    );

  return findTransactionByIdForUser(Number(result.lastInsertRowid), userId);
}

export function findDuplicateTransactionCandidates({
  userId,
  referenceNumber = null,
  amountPaise = null,
  transactionDate = null,
}) {
  const db = getDatabase();
  const matches = [];
  const seenIds = new Set();

  if (referenceNumber && referenceNumber.trim().length >= 4) {
    const byRef = db
      .prepare(
        `
        SELECT
          t.id,
          t.user_id AS userId,
          t.category_id AS categoryId,
          c.name AS categoryName,
          t.type,
          t.amount_paise AS amountPaise,
          t.description,
          t.payment_method AS paymentMethod,
          t.transaction_date AS transactionDate,
          t.reference_number AS referenceNumber,
          t.created_at AS createdAt
        FROM transactions t
        INNER JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ? AND lower(t.reference_number) = lower(?)
        ORDER BY t.id DESC
        LIMIT 5
        `
      )
      .all(userId, referenceNumber.trim());

    for (const row of byRef) {
      seenIds.add(row.id);
      matches.push({ ...row, matchType: 'reference_number' });
    }
  }

  if (Number.isSafeInteger(amountPaise) && amountPaise > 0 && transactionDate) {
    const byAmountDate = db
      .prepare(
        `
        SELECT
          t.id,
          t.user_id AS userId,
          t.category_id AS categoryId,
          c.name AS categoryName,
          t.type,
          t.amount_paise AS amountPaise,
          t.description,
          t.payment_method AS paymentMethod,
          t.transaction_date AS transactionDate,
          t.reference_number AS referenceNumber,
          t.created_at AS createdAt
        FROM transactions t
        INNER JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ?
          AND t.amount_paise = ?
          AND abs(julianday(t.transaction_date) - julianday(?)) <= 1
        ORDER BY t.id DESC
        LIMIT 10
        `
      )
      .all(userId, amountPaise, transactionDate);

    for (const row of byAmountDate) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        matches.push({ ...row, matchType: 'amount_and_date' });
      }
    }
  }

  return matches;
}

export function updateTransaction(
  id,
  userId,
  { categoryId, type, amountPaise, description, paymentMethod, transactionDate }
) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      UPDATE transactions
      SET category_id = ?,
          type = ?,
          amount_paise = ?,
          description = ?,
          payment_method = ?,
          transaction_date = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    )
    .run(categoryId, type, amountPaise, description, paymentMethod, transactionDate, id, userId);

  if (result.changes === 0) {
    return null;
  }
  return findTransactionByIdForUser(id, userId);
}

export function deleteTransaction(id, userId) {
  const db = getDatabase();
  const result = db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, userId);
  return result.changes > 0;
}

export function getSummaryTotals({ userId, startDate = null, endDate = null }) {
  const db = getDatabase();
  const clauses = ['user_id = ?'];
  const params = [userId];

  if (startDate) {
    clauses.push('transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('transaction_date <= ?');
    params.push(endDate);
  }

  const row = db
    .prepare(
      `
      SELECT
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS totalIncomePaise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS totalExpensesPaise,
        COUNT(*) AS transactionCount
      FROM transactions
      WHERE ${clauses.join(' AND ')}
      `
    )
    .get(...params);

  return {
    totalIncomePaise: row?.totalIncomePaise || 0,
    totalExpensesPaise: row?.totalExpensesPaise || 0,
    transactionCount: row?.transactionCount || 0,
  };
}

export function getMonthlyAggregates({ userId, startMonth }) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        substr(transaction_date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS incomePaise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expensesPaise
      FROM transactions
      WHERE user_id = ? AND substr(transaction_date, 1, 7) >= ?
      GROUP BY substr(transaction_date, 1, 7)
      ORDER BY month ASC
      `
    )
    .all(userId, startMonth);
}

export function getExpenseBreakdownByCategory({ userId, startDate = null, endDate = null }) {
  const db = getDatabase();
  const clauses = ["t.user_id = ?", "t.type = 'expense'"];
  const params = [userId];

  if (startDate) {
    clauses.push('t.transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('t.transaction_date <= ?');
    params.push(endDate);
  }

  return db
    .prepare(
      `
      SELECT
        c.id AS categoryId,
        c.name AS categoryName,
        c.color AS color,
        COALESCE(SUM(t.amount_paise), 0) AS totalPaise,
        COUNT(t.id) AS count
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE ${clauses.join(' AND ')}
      GROUP BY c.id, c.name, c.color
      ORDER BY totalPaise DESC
      `
    )
    .all(...params);
}

export function getRecentTransactions(userId, limit = 6) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        t.id,
        t.category_id AS categoryId,
        c.name AS categoryName,
        c.color AS categoryColor,
        t.type,
        t.amount_paise AS amountPaise,
        t.description,
        t.payment_method AS paymentMethod,
        t.transaction_date AS transactionDate
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ?
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT ?
      `
    )
    .all(userId, limit);
}

export function getMonthlyAggregatesInRange({ userId, startDate = null, endDate = null }) {
  const db = getDatabase();
  const clauses = ['user_id = ?'];
  const params = [userId];

  if (startDate) {
    clauses.push('transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('transaction_date <= ?');
    params.push(endDate);
  }

  return db
    .prepare(
      `
      SELECT
        substr(transaction_date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS incomePaise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS expensesPaise,
        COUNT(*) AS transactionCount
      FROM transactions
      WHERE ${clauses.join(' AND ')}
      GROUP BY substr(transaction_date, 1, 7)
      ORDER BY month ASC
      `
    )
    .all(...params);
}

export function getAvailableTransactionYears(userId) {
  const db = getDatabase();
  const rows = db
    .prepare(
      `
      SELECT DISTINCT CAST(substr(transaction_date, 1, 4) AS INTEGER) AS year
      FROM transactions
      WHERE user_id = ?
      ORDER BY year DESC
      `
    )
    .all(userId);
  return rows.map((r) => r.year).filter(Number.isFinite);
}

export function getTransactionsForExport({ userId, startDate = null, endDate = null, type = null }) {
  const db = getDatabase();
  const clauses = ['t.user_id = ?'];
  const params = [userId];

  if (type) {
    clauses.push('t.type = ?');
    params.push(type);
  }
  if (startDate) {
    clauses.push('t.transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('t.transaction_date <= ?');
    params.push(endDate);
  }

  return db
    .prepare(
      `
      SELECT
        t.id,
        t.transaction_date AS transactionDate,
        t.type,
        c.name AS categoryName,
        t.description,
        t.payment_method AS paymentMethod,
        t.amount_paise AS amountPaise
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY t.transaction_date ASC, t.id ASC
      `
    )
    .all(...params);
}

export function getRecurringExpenseCandidates(userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        lower(trim(t.description)) AS normalizedDesc,
        MIN(t.description) AS sampleDesc,
        c.id AS categoryId,
        c.name AS categoryName,
        COUNT(*) AS occurrences,
        COUNT(DISTINCT substr(t.transaction_date, 1, 7)) AS distinctMonths,
        COALESCE(SUM(t.amount_paise), 0) AS totalPaise,
        CAST(ROUND(AVG(t.amount_paise)) AS INTEGER) AS avgPaise
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ?
        AND t.type = 'expense'
        AND length(trim(t.description)) >= 3
      GROUP BY lower(trim(t.description)), t.category_id
      HAVING distinctMonths >= 2 AND occurrences >= 2
      ORDER BY totalPaise DESC
      LIMIT 8
      `
    )
    .all(userId);
}

export function getRepeatedSmallExpenses({
  userId,
  startDate = null,
  endDate = null,
  maxAmountPaise = 50000,
}) {
  const db = getDatabase();
  const clauses = ["t.user_id = ?", "t.type = 'expense'", 't.amount_paise <= ?'];
  const params = [userId, maxAmountPaise];

  if (startDate) {
    clauses.push('t.transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('t.transaction_date <= ?');
    params.push(endDate);
  }

  return db
    .prepare(
      `
      SELECT
        c.id AS categoryId,
        c.name AS categoryName,
        CASE
          WHEN length(trim(t.description)) >= 2 THEN lower(trim(t.description))
          ELSE c.name
        END AS groupKey,
        CASE
          WHEN length(trim(t.description)) >= 2 THEN MIN(t.description)
          ELSE c.name || ' (small purchases)'
        END AS label,
        COUNT(*) AS occurrences,
        COALESCE(SUM(t.amount_paise), 0) AS totalPaise,
        CAST(ROUND(AVG(t.amount_paise)) AS INTEGER) AS avgPaise
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE ${clauses.join(' AND ')}
      GROUP BY t.category_id, groupKey
      HAVING occurrences >= 3
      ORDER BY totalPaise DESC
      LIMIT 6
      `
    )
    .all(...params);
}

export function getDailyExpenseTotals({ userId, startDate = null, endDate = null }) {
  const db = getDatabase();
  const clauses = ['user_id = ?', "type = 'expense'"];
  const params = [userId];

  if (startDate) {
    clauses.push('transaction_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    clauses.push('transaction_date <= ?');
    params.push(endDate);
  }

  return db
    .prepare(
      `
      SELECT
        transaction_date AS date,
        COALESCE(SUM(amount_paise), 0) AS totalPaise,
        COUNT(*) AS count
      FROM transactions
      WHERE ${clauses.join(' AND ')}
      GROUP BY transaction_date
      ORDER BY transaction_date ASC
      `
    )
    .all(...params);
}

export function getCategoryMonthlyHistory({ userId, startMonth }) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        substr(t.transaction_date, 1, 7) AS month,
        c.id AS categoryId,
        c.name AS categoryName,
        c.color AS color,
        COALESCE(SUM(t.amount_paise), 0) AS totalPaise,
        COUNT(*) AS count
      FROM transactions t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ?
        AND t.type = 'expense'
        AND substr(t.transaction_date, 1, 7) >= ?
      GROUP BY substr(t.transaction_date, 1, 7), c.id, c.name, c.color
      ORDER BY month ASC
      `
    )
    .all(userId, startMonth);
}
