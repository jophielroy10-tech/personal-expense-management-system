import { getDatabase } from '../config/database.js';

const SENSITIVE_KEY_RE = /pass|secret|token|cookie|hash|api_?key|authorization/i;

export function sanitizeAuditMetadata(raw = {}) {
  if (!raw || typeof raw !== 'object') {
    return '{}';
  }
  const clean = {};
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      clean[key] = '[REDACTED]';
      continue;
    }
    if (value === undefined) continue;
    if (typeof value === 'string') {
      clean[key] = value.slice(0, 200);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 20).map((v) => String(v).slice(0, 80));
    }
  }
  return JSON.stringify(clean);
}

export function recordAuditLog({
  userId = null,
  adminId = null,
  actionType,
  status = 'success',
  req = null,
  metadata = {},
}) {
  try {
    const db = getDatabase();
    const safeStatus = ['success', 'failure', 'denied'].includes(status) ? status : 'success';
    const ipAddress = req?.ip ? String(req.ip).slice(0, 64) : '';
    const metadataJson = sanitizeAuditMetadata(metadata);

    db.prepare(
      `
      INSERT INTO audit_logs (
        user_id, admin_id, action_type, status, ip_address, metadata_json
      )
      VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run(
      userId ?? null,
      adminId ?? null,
      String(actionType || 'EVENT').slice(0, 64),
      safeStatus,
      ipAddress,
      metadataJson
    );
  } catch {
    // Non-blocking audit trail write
  }
}

export function recordLoginAttempt({
  userId = null,
  identifier = '',
  success,
  failureReason = '',
  req = null,
}) {
  try {
    const db = getDatabase();
    const ipAddress = req?.ip ? String(req.ip).slice(0, 64) : '';
    const userAgent = req?.get?.('user-agent') ? String(req.get('user-agent')).slice(0, 200) : '';

    db.prepare(
      `
      INSERT INTO login_attempts (
        user_id, identifier, ip_address, user_agent, success, failure_reason
      )
      VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run(
      userId ?? null,
      String(identifier || '').slice(0, 120),
      ipAddress,
      userAgent,
      success ? 1 : 0,
      String(failureReason || '').slice(0, 120)
    );
  } catch {
    // Non-blocking login monitor write
  }
}

export function recordPasswordResetEvent({
  userId,
  initiatedByAdminId = null,
  method,
  forceChangeNextLogin = false,
  status = 'completed',
}) {
  try {
    const db = getDatabase();
    db.prepare(
      `
      INSERT INTO password_reset_events (
        user_id, initiated_by_admin_id, method, force_change_next_login, status
      )
      VALUES (?, ?, ?, ?, ?)
      `
    ).run(
      userId,
      initiatedByAdminId ?? null,
      method,
      forceChangeNextLogin ? 1 : 0,
      status
    );
  } catch {
    // Non-blocking event write
  }
}

function buildAuditDescription(row, metadata) {
  const target = row.userUsername ? `@${row.userUsername}` : row.userEmail || 'system';
  switch (row.actionType) {
    case 'USER_REGISTERED':
      return `Registered account ${target} (${metadata.mode || 'signup'})`;
    case 'LOGIN_SUCCESS':
      return `Successful login for ${target}`;
    case 'LOGIN_FAILED':
      return `Failed login attempt (${metadata.reason || 'INVALID_CREDENTIALS'})`;
    case 'LOGOUT':
      return `Signed out ${target}`;
    case 'PASSWORD_RESET_REQUESTED':
      return `Requested password reset code for ${target}`;
    case 'PASSWORD_RESET':
      return `Completed password reset for ${target}`;
    case 'PASSWORD_CHANGED':
      return `Updated account password for ${target}`;
    case 'USER_CREATED_BY_ADMIN':
      return `Admin provisioned account ${target} as ${String(metadata.role || 'user').toUpperCase()}`;
    case 'USER_PROFILE_UPDATED':
      return `Updated profile details for ${target}`;
    case 'ROLE_CHANGED':
      return `Changed role for ${target} (${metadata.fromRole || ''} -> ${metadata.toRole || ''})`;
    case 'ACCOUNT_SUSPENDED':
      return `Suspended account ${target} and revoked sessions`;
    case 'ACCOUNT_RESTORED':
      return `Restored suspended account ${target}`;
    case 'ACCOUNT_ACTIVATED':
      return `Activated account ${target}`;
    case 'ACCOUNT_DEACTIVATED':
      return `Deactivated account ${target} and revoked sessions`;
    case 'ADMIN_PASSWORD_RESET':
      return `Admin reset password for ${target} (${metadata.method || 'admin_direct'})`;
    case 'ADMIN_RESET_CODE_ISSUED':
      return `Issued temporary reset code for ${target}`;
    case 'SESSIONS_REVOKED':
      return `Revoked active sessions for ${target}`;
    case 'ROLE_PERMISSIONS_UPDATED':
      return 'Updated delegated ADMIN role permissions matrix';
    case 'SYSTEM_SETTINGS_UPDATED':
      return 'Updated system governance configuration settings';
    case 'PERMISSION_DENIED':
      return `Blocked unauthorized access to ${metadata.path || 'protected route'} (missing ${metadata.permission || 'permission'})`;
    case 'SUPERADMIN_ACCESS_DENIED':
      return `Blocked non-Superadmin access attempt to ${metadata.path || 'Superadmin endpoint'}`;
    default:
      return `${row.actionType} (${row.status})`;
  }
}

export function queryAuditLogs({
  userId = null,
  actionType = null,
  status = null,
  startDate = null,
  endDate = null,
  sortDir = 'desc',
  page = 1,
  limit = 20,
} = {}) {
  const db = getDatabase();
  const safeLimit = Math.min(100, Math.max(5, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const orderDir = sortDir === 'asc' ? 'ASC' : 'DESC';

  const conditions = [];
  const params = [];

  if (userId) {
    conditions.push('(a.user_id = ? OR a.admin_id = ?)');
    params.push(userId, userId);
  }
  if (actionType && actionType !== 'all') {
    conditions.push('a.action_type = ?');
    params.push(actionType);
  }
  if (status && status !== 'all') {
    conditions.push('a.status = ?');
    params.push(status);
  }
  if (startDate) {
    conditions.push('substr(a.created_at, 1, 10) >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('substr(a.created_at, 1, 10) <= ?');
    params.push(endDate);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM audit_logs a ${whereClause}`)
    .get(...params);

  const items = db
    .prepare(
      `
      SELECT
        a.id,
        a.user_id AS userId,
        u.username AS userUsername,
        u.name AS userName,
        u.email AS userEmail,
        a.admin_id AS adminId,
        adm.username AS adminUsername,
        adm.email AS adminEmail,
        a.action_type AS actionType,
        a.status,
        a.ip_address AS ipAddress,
        a.metadata_json AS metadataJson,
        a.created_at AS createdAt
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN users adm ON adm.id = a.admin_id
      ${whereClause}
      ORDER BY a.id ${orderDir}
      LIMIT ? OFFSET ?
      `
    )
    .all(...params, safeLimit, offset)
    .map((row) => {
      const metadata = row.metadataJson ? JSON.parse(row.metadataJson) : {};
      return {
        ...row,
        metadata,
        description: buildAuditDescription(row, metadata),
      };
    });

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: totalRow?.count || 0,
      totalPages: Math.max(1, Math.ceil((totalRow?.count || 0) / safeLimit)),
    },
  };
}

export function queryLoginAttempts({
  search = '',
  username = '',
  success = 'all',
  startDate = null,
  endDate = null,
  sortDir = 'desc',
  page = 1,
  limit = 20,
} = {}) {
  const db = getDatabase();
  const safeLimit = Math.min(100, Math.max(5, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const orderDir = sortDir === 'asc' ? 'ASC' : 'DESC';
  const effectiveSearch = (search || username || '').trim();

  const conditions = [];
  const params = [];

  if (effectiveSearch) {
    const like = `%${effectiveSearch}%`;
    conditions.push('(l.identifier LIKE ? OR u.email LIKE ? OR u.username LIKE ?)');
    params.push(like, like, like);
  }
  if (success === 'true' || success === '1') {
    conditions.push('l.success = 1');
  } else if (success === 'false' || success === '0') {
    conditions.push('l.success = 0');
  }
  if (startDate) {
    conditions.push('substr(l.created_at, 1, 10) >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('substr(l.created_at, 1, 10) <= ?');
    params.push(endDate);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db
    .prepare(
      `SELECT COUNT(*) AS count FROM login_attempts l LEFT JOIN users u ON u.id = l.user_id ${whereClause}`
    )
    .get(...params);

  const items = db
    .prepare(
      `
      SELECT
        l.id,
        l.user_id AS userId,
        u.username AS userUsername,
        u.name AS userName,
        l.identifier,
        l.ip_address AS ipAddress,
        l.user_agent AS userAgent,
        l.success,
        l.failure_reason AS failureReason,
        l.created_at AS createdAt
      FROM login_attempts l
      LEFT JOIN users u ON u.id = l.user_id
      ${whereClause}
      ORDER BY l.id ${orderDir}
      LIMIT ? OFFSET ?
      `
    )
    .all(...params, safeLimit, offset)
    .map((row) => ({
      ...row,
      username: row.userUsername || row.identifier,
      timestamp: row.createdAt,
      success: row.success === 1,
    }));

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: totalRow?.count || 0,
      totalPages: Math.max(1, Math.ceil((totalRow?.count || 0) / safeLimit)),
    },
  };
}

export function listPasswordResetEvents({ userId = null, limit = 50 } = {}) {
  const db = getDatabase();
  const safeLimit = Math.min(100, Math.max(5, Number(limit) || 50));
  const where = userId ? 'WHERE e.user_id = ?' : '';
  const params = userId ? [userId, safeLimit] : [safeLimit];

  return db
    .prepare(
      `
      SELECT
        e.id,
        e.user_id AS userId,
        u.username AS userUsername,
        u.name AS userName,
        u.email AS userEmail,
        e.initiated_by_admin_id AS initiatedByAdminId,
        adm.email AS adminEmail,
        e.method,
        e.force_change_next_login AS forceChangeNextLogin,
        e.status,
        e.created_at AS createdAt
      FROM password_reset_events e
      INNER JOIN users u ON u.id = e.user_id
      LEFT JOIN users adm ON adm.id = e.initiated_by_admin_id
      ${where}
      ORDER BY e.id DESC
      LIMIT ?
      `
    )
    .all(...params)
    .map((row) => ({
      ...row,
      forceChangeNextLogin: row.forceChangeNextLogin === 1,
    }));
}
