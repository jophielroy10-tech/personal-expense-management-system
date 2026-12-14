import { getDatabase } from '../config/database.js';

export function listChatSessions(userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        s.id,
        s.user_id AS userId,
        s.title,
        s.created_at AS createdAt,
        s.updated_at AS updatedAt,
        (
          SELECT COUNT(*)
          FROM ai_chat_messages m
          WHERE m.session_id = s.id AND m.user_id = s.user_id
        ) AS messageCount
      FROM ai_chat_sessions s
      WHERE s.user_id = ?
      ORDER BY s.updated_at DESC, s.id DESC
      LIMIT 20
      `
    )
    .all(userId);
}

export function findChatSessionById(sessionId, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, user_id AS userId, title, created_at AS createdAt, updated_at AS updatedAt
      FROM ai_chat_sessions
      WHERE id = ? AND user_id = ?
      `
    )
    .get(sessionId, userId);
}

export function createChatSession(userId, title = 'Financial Assistant') {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      INSERT INTO ai_chat_sessions (user_id, title)
      VALUES (?, ?)
      `
    )
    .run(userId, title.trim().slice(0, 80) || 'Financial Assistant');

  return findChatSessionById(Number(result.lastInsertRowid), userId);
}

export function deleteChatSession(sessionId, userId) {
  const db = getDatabase();
  const result = db
    .prepare('DELETE FROM ai_chat_sessions WHERE id = ? AND user_id = ?')
    .run(sessionId, userId);
  return result.changes > 0;
}

export function listChatMessages(sessionId, userId, limit = 40) {
  const db = getDatabase();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        session_id AS sessionId,
        user_id AS userId,
        role,
        content,
        supporting_data_json AS supportingDataJson,
        provider_mode AS providerMode,
        created_at AS createdAt
      FROM ai_chat_messages
      WHERE session_id = ? AND user_id = ?
      ORDER BY id ASC
      LIMIT ?
      `
    )
    .all(sessionId, userId, limit);

  return rows.map((row) => ({
    id: row.id,
    sessionId: row.sessionId,
    role: row.role,
    content: row.content,
    supportingData: row.supportingDataJson ? JSON.parse(row.supportingDataJson) : null,
    providerMode: row.providerMode,
    createdAt: row.createdAt,
  }));
}

export function addChatMessage({
  sessionId,
  userId,
  role,
  content,
  supportingData = null,
  providerMode = 'local-fallback',
}) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
        INSERT INTO ai_chat_messages (
          session_id, user_id, role, content, supporting_data_json, provider_mode
        )
        VALUES (?, ?, ?, ?, ?, ?)
        `
      )
      .run(
        sessionId,
        userId,
        role,
        content,
        supportingData ? JSON.stringify(supportingData) : null,
        providerMode
      );

    db.prepare(
      `
      UPDATE ai_chat_sessions
      SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    ).run(sessionId, userId);

    const row = db
      .prepare(
        `
        SELECT
          id,
          session_id AS sessionId,
          role,
          content,
          supporting_data_json AS supportingDataJson,
          provider_mode AS providerMode,
          created_at AS createdAt
        FROM ai_chat_messages
        WHERE id = ?
        `
      )
      .get(Number(result.lastInsertRowid));

    return {
      ...row,
      supportingData: row.supportingDataJson ? JSON.parse(row.supportingDataJson) : null,
    };
  });

  return tx();
}

export function upsertSmartNotifications(userId, alerts) {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const activeKeys = [];
    const upsertStmt = db.prepare(`
      INSERT INTO ai_notifications (
        user_id, dedupe_key, type, severity, title, message, metadata_json, is_read, is_dismissed
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)
      ON CONFLICT(user_id, dedupe_key) DO UPDATE SET
        severity = excluded.severity,
        title = excluded.title,
        message = excluded.message,
        metadata_json = excluded.metadata_json,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `);

    for (const alert of alerts) {
      activeKeys.push(alert.dedupeKey);
      upsertStmt.run(
        userId,
        alert.dedupeKey,
        alert.type,
        alert.severity,
        alert.title,
        alert.message,
        alert.metadata ? JSON.stringify(alert.metadata) : null
      );
    }

    // Remove obsolete alerts whose condition no longer triggers
    if (activeKeys.length === 0) {
      db.prepare('DELETE FROM ai_notifications WHERE user_id = ?').run(userId);
    } else {
      const placeholders = activeKeys.map(() => '?').join(', ');
      db.prepare(
        `DELETE FROM ai_notifications WHERE user_id = ? AND dedupe_key NOT IN (${placeholders})`
      ).run(userId, ...activeKeys);
    }
  });

  tx();
}

export function listNotificationsForUser(userId, includeDismissed = false) {
  const db = getDatabase();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        user_id AS userId,
        dedupe_key AS dedupeKey,
        type,
        severity,
        title,
        message,
        metadata_json AS metadataJson,
        is_read AS isRead,
        is_dismissed AS isDismissed,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM ai_notifications
      WHERE user_id = ?
        ${includeDismissed ? '' : 'AND is_dismissed = 0'}
      ORDER BY
        is_read ASC,
        CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 WHEN 'info' THEN 2 ELSE 3 END,
        updated_at DESC
      `
    )
    .all(userId);

  return rows.map((row) => ({
    ...row,
    isRead: Boolean(row.isRead),
    isDismissed: Boolean(row.isDismissed),
    metadata: row.metadataJson ? JSON.parse(row.metadataJson) : null,
  }));
}

export function markNotificationRead(id, userId) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      UPDATE ai_notifications
      SET is_read = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    )
    .run(id, userId);
  return result.changes > 0;
}

export function dismissNotification(id, userId) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      UPDATE ai_notifications
      SET is_dismissed = 1, is_read = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    )
    .run(id, userId);
  return result.changes > 0;
}

export function markAllNotificationsRead(userId) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE ai_notifications
    SET is_read = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE user_id = ? AND is_dismissed = 0
    `
  ).run(userId);
}
