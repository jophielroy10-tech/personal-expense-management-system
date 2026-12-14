import { getDatabase } from '../config/database.js';

export function recordUserActivity({
  userId = null,
  actorEmail = '',
  action,
  category = 'general',
  details = '',
  req = null,
}) {
  try {
    const db = getDatabase();
    const ipAddress = req?.ip ? String(req.ip).slice(0, 64) : '';
    db.prepare(
      `
      INSERT INTO user_activity_logs (
        user_id, actor_email, action, category, details, ip_address
      )
      VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run(
      userId ?? null,
      String(actorEmail || '').slice(0, 120),
      String(action || 'EVENT').slice(0, 64),
      String(category || 'general').slice(0, 32),
      String(details || '').slice(0, 400),
      ipAddress
    );
  } catch {
    // Audit log writes must never interrupt user actions or fail requests
  }
}

export function listActivityLogsForUser(userId, limit = 150) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        id,
        user_id AS userId,
        actor_email AS actorEmail,
        action,
        category,
        details,
        ip_address AS ipAddress,
        created_at AS createdAt
      FROM user_activity_logs
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT ?
      `
    )
    .all(userId, limit);
}
