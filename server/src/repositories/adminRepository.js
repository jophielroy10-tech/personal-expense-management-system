import fs from 'node:fs';
import path from 'node:path';
import { checkDatabaseHealth, getDatabase } from '../config/database.js';
import { env } from '../config/env.js';
import { listAvailableBackups } from '../services/backupService.js';
import { getAiProviderStatus } from '../services/aiService.js';
import { listPasswordResetEvents, queryAuditLogs, queryLoginAttempts } from './auditRepository.js';
import { getSystemSettings } from './systemSettingsRepository.js';

function getActiveSessionCountMap(db) {
  const now = Date.now();
  const rows = db.prepare('SELECT sess FROM sessions WHERE expires_at > ?').all(now);
  const map = new Map();
  let totalActiveSessions = 0;

  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.sess);
      if (parsed?.userId) {
        totalActiveSessions += 1;
        map.set(parsed.userId, (map.get(parsed.userId) || 0) + 1);
      }
    } catch {
      // Ignore invalid session JSON
    }
  }

  return { map, totalActiveSessions };
}

export function getAdminDashboardOverviewData() {
  const db = getDatabase();
  const dbHealthy = checkDatabaseHealth();
  const aiStatus = getAiProviderStatus();

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const currentMonth = todayStr.slice(0, 7);

  const weekStart = new Date(now);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const weekStartStr = weekStart.toISOString().slice(0, 10);

  const days30 = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    days30.push(d.toISOString().slice(0, 10));
  }
  const start30Str = days30[0];

  const userCounts = db
    .prepare(
      `
      SELECT
        COALESCE(COUNT(*), 0) AS totalUsers,
        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS activeUsers,
        COALESCE(SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END), 0) AS suspendedUsers,
        COALESCE(SUM(CASE WHEN status = 'deactivated' THEN 1 ELSE 0 END), 0) AS deactivatedUsers,
        COALESCE(SUM(CASE WHEN role = 'superadmin' THEN 1 ELSE 0 END), 0) AS totalSuperadmins,
        COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS totalAdmins,
        COALESCE(SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END), 0) AS totalStandardUsers,
        COALESCE(SUM(CASE WHEN substr(created_at, 1, 10) = ? THEN 1 ELSE 0 END), 0) AS newUsersToday,
        COALESCE(SUM(CASE WHEN substr(created_at, 1, 10) >= ? THEN 1 ELSE 0 END), 0) AS newUsersThisWeek,
        COALESCE(SUM(CASE WHEN substr(created_at, 1, 7) = ? THEN 1 ELSE 0 END), 0) AS newRegistrationsThisMonth,
        COALESCE(SUM(CASE WHEN must_change_password = 1 THEN 1 ELSE 0 END), 0) AS forcedPasswordUsers
      FROM users
      `
    )
    .get(todayStr, weekStartStr, currentMonth);

  const loginStats = db
    .prepare(
      `
      SELECT
        COALESCE(COUNT(*), 0) AS totalAttempts,
        COALESCE(SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END), 0) AS successfulLogins,
        COALESCE(SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END), 0) AS failedLogins,
        COALESCE(SUM(CASE WHEN success = 1 AND substr(created_at, 1, 10) = ? THEN 1 ELSE 0 END), 0) AS successfulLoginsToday,
        COALESCE(SUM(CASE WHEN success = 0 AND substr(created_at, 1, 10) = ? THEN 1 ELSE 0 END), 0) AS failedLoginsToday,
        COALESCE(SUM(CASE WHEN success = 0 AND created_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END), 0) AS failedLogins24h
      FROM login_attempts
      `
    )
    .get(todayStr, todayStr);

  const resetStats = db
    .prepare(
      `
      SELECT
        COALESCE((SELECT COUNT(*) FROM password_reset_requests WHERE status = 'pending' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), 0) AS pendingResetRequests,
        COALESCE((SELECT COUNT(*) FROM password_reset_events WHERE status = 'completed'), 0) AS completedResets,
        COALESCE((SELECT COUNT(*) FROM password_reset_events WHERE substr(created_at, 1, 10) = ?), 0) AS resetsToday,
        COALESCE((SELECT COUNT(*) FROM password_reset_events), 0) AS totalResetEvents
      `
    )
    .get(todayStr);

  const { totalActiveSessions } = getActiveSessionCountMap(db);

  const recentRegistrations = db
    .prepare(
      `
      SELECT id, username, name, email, role, status, created_at AS createdAt
      FROM users
      ORDER BY id DESC
      LIMIT 8
      `
    )
    .all();

  const recentlyActiveUsers = db
    .prepare(
      `
      SELECT id, username, name, email, role, status, last_login_at AS lastLoginAt
      FROM users
      WHERE last_login_at IS NOT NULL
      ORDER BY last_login_at DESC
      LIMIT 8
      `
    )
    .all();

  const recentlySuspendedAccounts = db
    .prepare(
      `
      SELECT id, username, name, email, role, status, updated_at AS updatedAt
      FROM users
      WHERE status = 'suspended'
      ORDER BY updated_at DESC
      LIMIT 6
      `
    )
    .all();

  const recentLogins = db
    .prepare(
      `
      SELECT
        l.id,
        l.user_id AS userId,
        l.identifier,
        u.username,
        u.name,
        l.success,
        l.failure_reason AS failureReason,
        l.ip_address AS ipAddress,
        l.created_at AS createdAt
      FROM login_attempts l
      LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.id DESC
      LIMIT 10
      `
    )
    .all()
    .map((r) => ({ ...r, success: r.success === 1 }));

  const recentResetEvents = listPasswordResetEvents({ limit: 8 });
  const recentAuditEvents = queryAuditLogs({ page: 1, limit: 10 }).items;

  // Build real 30-day & 7-day chart series from SQLite records
  const regByDay = new Map(
    db
      .prepare(
        `
        SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS cnt
        FROM users
        WHERE substr(created_at, 1, 10) >= ?
        GROUP BY day
        `
      )
      .all(start30Str)
      .map((r) => [r.day, r.cnt])
  );

  const loginByDay = new Map();
  for (const row of db
    .prepare(
      `
      SELECT
        substr(created_at, 1, 10) AS day,
        COALESCE(SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END), 0) AS okCount,
        COALESCE(SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END), 0) AS failCount
      FROM login_attempts
      WHERE substr(created_at, 1, 10) >= ?
      GROUP BY day
      `
    )
    .all(start30Str)) {
    loginByDay.set(row.day, row);
  }

  const resetByDay = new Map(
    db
      .prepare(
        `
        SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS cnt
        FROM password_reset_events
        WHERE substr(created_at, 1, 10) >= ?
        GROUP BY day
        `
      )
      .all(start30Str)
      .map((r) => [r.day, r.cnt])
  );

  const activitySeries30d = days30.map((day) => {
    const l = loginByDay.get(day);
    return {
      date: day.slice(5),
      fullDate: day,
      registrations: regByDay.get(day) || 0,
      successfulLogins: l?.okCount || 0,
      failedLogins: l?.failCount || 0,
      passwordResets: resetByDay.get(day) || 0,
    };
  });
  const activitySeries = activitySeries30d.slice(-7);

  const stats = {
    totalUsers: userCounts?.totalUsers || 0,
    activeUsers: userCounts?.activeUsers || 0,
    suspendedUsers: userCounts?.suspendedUsers || 0,
    deactivatedUsers: userCounts?.deactivatedUsers || 0,
    totalSuperadmins: userCounts?.totalSuperadmins || 0,
    totalAdmins: userCounts?.totalAdmins || 0,
    totalStandardUsers: userCounts?.totalStandardUsers || 0,
    newUsersToday: userCounts?.newUsersToday || 0,
    newUsersThisWeek: userCounts?.newUsersThisWeek || 0,
    newRegistrationsThisMonth: userCounts?.newRegistrationsThisMonth || 0,
    forcedPasswordUsers: userCounts?.forcedPasswordUsers || 0,
    activeSessions: totalActiveSessions,
    totalLoginAttempts: loginStats?.totalAttempts || 0,
    successfulLogins: loginStats?.successfulLogins || 0,
    failedLogins: loginStats?.failedLogins || 0,
    successfulLoginsToday: loginStats?.successfulLoginsToday || 0,
    failedLoginsToday: loginStats?.failedLoginsToday || 0,
    failedLogins24h: loginStats?.failedLogins24h || 0,
    pendingResetRequests: resetStats?.pendingResetRequests || 0,
    completedResets: resetStats?.completedResets || 0,
    resetsToday: resetStats?.resetsToday || 0,
    totalResetEvents: resetStats?.totalResetEvents || 0,
  };

  const systemHealth = {
    backend: 'ACTIVE',
    database: dbHealthy ? 'ACTIVE' : 'INACTIVE',
    authentication: 'ACTIVE',
    session: 'ACTIVE',
    auditLogging: 'ACTIVE',
    aiProvider: aiStatus.hasApiKey ? 'ACTIVE' : 'NOT_CONFIGURED',
    aiProviderName: aiStatus.configuredProvider || 'Local Fallback',
    aiModel: aiStatus.activeModel || 'Rule-based fallback',
  };

  return {
    users: {
      total: stats.totalUsers,
      active: stats.activeUsers,
      suspended: stats.suspendedUsers,
      deactivated: stats.deactivatedUsers,
      superadmins: stats.totalSuperadmins,
      admins: stats.totalAdmins,
      normalUsers: stats.totalStandardUsers,
    },
    registrations: {
      today: stats.newUsersToday,
      thisWeek: stats.newUsersThisWeek,
      thisMonth: stats.newRegistrationsThisMonth,
      last7Days: activitySeries,
      last30Days: activitySeries30d,
    },
    logins: {
      total: stats.totalLoginAttempts,
      successful: stats.successfulLogins,
      failed: stats.failedLogins,
      successfulToday: stats.successfulLoginsToday,
      failedToday: stats.failedLoginsToday,
    },
    passwordResets: {
      total: stats.totalResetEvents,
      today: stats.resetsToday,
      completed: stats.completedResets,
      pending: stats.pendingResetRequests,
    },
    systemHealth,
    recentActivity: recentAuditEvents,
    stats,
    recentRegistrations,
    recentlyActiveUsers,
    recentlySuspendedAccounts,
    recentLogins,
    recentResetEvents,
    recentAuditEvents,
    activitySeries,
    activitySeries30d,
    privacyNotice:
      'Financial Data Privacy Enforced: Overview analytics show user, registration, login, security, and system health telemetry only. Private transactions, budgets, goals, and AI chats remain isolated to each account owner.',
  };
}

export function queryManagedUsers({
  search = '',
  role = 'all',
  status = 'all',
  sortBy = 'createdAt',
  sortDir = 'desc',
  page = 1,
  limit = 10,
} = {}) {
  const db = getDatabase();
  const { map: sessionCountMap } = getActiveSessionCountMap(db);

  const sortColMap = {
    createdAt: 'u.created_at',
    lastLoginAt: "COALESCE(u.last_login_at, '')",
    name: 'u.name COLLATE NOCASE',
    username: 'u.username COLLATE NOCASE',
  };
  const orderCol = sortColMap[sortBy] || 'u.created_at';
  const orderDir = sortDir === 'asc' ? 'ASC' : 'DESC';

  const safeLimit = Math.min(100, Math.max(5, Number(limit) || 10));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const conditions = [];
  const params = [];

  if (search.trim()) {
    const like = `%${search.trim()}%`;
    conditions.push('(u.username LIKE ? OR u.name LIKE ? OR u.email LIKE ?)');
    params.push(like, like, like);
  }
  if (role && role !== 'all') {
    conditions.push('u.role = ?');
    params.push(role);
  }
  if (status && status !== 'all') {
    conditions.push('u.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db.prepare(`SELECT COUNT(*) AS count FROM users u ${whereClause}`).get(...params);

  const users = db
    .prepare(
      `
      SELECT
        u.id,
        u.username,
        u.name,
        u.email,
        u.role,
        u.status,
        u.must_change_password AS mustChangePassword,
        u.last_login_at AS lastLoginAt,
        u.currency,
        u.created_at AS createdAt,
        u.updated_at AS updatedAt,
        (SELECT COUNT(*) FROM audit_logs a WHERE a.user_id = u.id) AS auditEventCount,
        (SELECT COUNT(*) FROM login_attempts l WHERE l.user_id = u.id AND l.success = 0) AS failedLoginCount,
        (SELECT MAX(a.action_type) FROM audit_logs a WHERE a.user_id = u.id AND a.id = (SELECT MAX(a2.id) FROM audit_logs a2 WHERE a2.user_id = u.id)) AS lastAuditAction
      FROM users u
      ${whereClause}
      ORDER BY ${orderCol} ${orderDir}, u.id DESC
      LIMIT ? OFFSET ?
      `
    )
    .all(...params, safeLimit, offset);

  const pendingResets = db
    .prepare(
      `
      SELECT id, user_id AS userId, reset_code AS resetCode, expires_at AS expiresAt, created_at AS createdAt
      FROM password_reset_requests
      WHERE status = 'pending' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      ORDER BY id DESC
      `
    )
    .all();

  const resetByUser = new Map();
  for (const r of pendingResets) {
    if (!resetByUser.has(r.userId)) {
      resetByUser.set(r.userId, r);
    }
  }

  return {
    items: users.map((u) => ({
      ...u,
      mustChangePassword: u.mustChangePassword === 1,
      passwordStatus: 'bcrypt-protected',
      activeSessionCount: sessionCountMap.get(u.id) || 0,
      pendingReset: resetByUser.get(u.id) || null,
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: totalRow?.count || 0,
      totalPages: Math.max(1, Math.ceil((totalRow?.count || 0) / safeLimit)),
    },
  };
}

export function getAdminUserSecurityProfile(userId) {
  const db = getDatabase();
  const { map: sessionCountMap } = getActiveSessionCountMap(db);

  const user = db
    .prepare(
      `
      SELECT
        id, username, name, email, role, status,
        must_change_password AS mustChangePassword,
        last_login_at AS lastLoginAt,
        currency, created_at AS createdAt, updated_at AS updatedAt
      FROM users
      WHERE id = ?
      `
    )
    .get(userId);

  if (!user) {
    return null;
  }

  const recentLogins = queryLoginAttempts({ search: user.email, page: 1, limit: 15 }).items;
  const resetEvents = listPasswordResetEvents({ userId, limit: 20 });
  const auditEvents = queryAuditLogs({ userId, page: 1, limit: 25 }).items;
  const pendingResets = db
    .prepare(
      `
      SELECT id, reset_code AS resetCode, status, expires_at AS expiresAt, created_at AS createdAt
      FROM password_reset_requests
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT 10
      `
    )
    .all(userId);

  return {
    user: {
      ...user,
      mustChangePassword: user.mustChangePassword === 1,
      passwordStatus: 'bcrypt-protected',
      activeSessionCount: sessionCountMap.get(user.id) || 0,
    },
    recentLogins,
    resetEvents,
    pendingResets,
    auditEvents,
  };
}

export function listPendingResetRequests(limit = 50) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT
        r.id,
        r.user_id AS userId,
        u.username AS userUsername,
        u.name AS userName,
        u.email AS userEmail,
        r.reset_code AS resetCode,
        CASE
          WHEN r.status = 'pending' AND r.expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN 'expired'
          ELSE r.status
        END AS status,
        r.expires_at AS expiresAt,
        r.created_at AS createdAt,
        r.resolved_at AS resolvedAt
      FROM password_reset_requests r
      INNER JOIN users u ON u.id = r.user_id
      ORDER BY r.id DESC
      LIMIT ?
      `
    )
    .all(limit);
}

export function getSecurityCenterData() {
  const db = getDatabase();
  const settings = getSystemSettings();
  const pendingRequests = listPendingResetRequests(50);
  const resetEvents = listPasswordResetEvents({ limit: 50 });
  const forcedUsers = db
    .prepare(
      `
      SELECT id, username, name, email, role, status, updated_at AS updatedAt
      FROM users
      WHERE must_change_password = 1
      ORDER BY updated_at DESC
      `
    )
    .all();

  const { map: sessionMap, totalActiveSessions } = getActiveSessionCountMap(db);
  const activeSessionUsers = db
    .prepare(
      `
      SELECT id, username, name, email, role, last_login_at AS lastLoginAt
      FROM users
      ORDER BY last_login_at DESC
      `
    )
    .all()
    .filter((u) => (sessionMap.get(u.id) || 0) > 0)
    .map((u) => ({
      ...u,
      activeSessionCount: sessionMap.get(u.id) || 0,
    }));

  const loginStats = db
    .prepare(
      `
      SELECT
        SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failedLoginsTotal,
        SUM(CASE WHEN success = 0 AND created_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS failedLogins24h
      FROM login_attempts
      `
    )
    .get();

  const accountCounts = db
    .prepare(
      `
      SELECT
        SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspendedAccountsCount,
        SUM(CASE WHEN status = 'deactivated' THEN 1 ELSE 0 END) AS deactivatedAccountsCount
      FROM users
      `
    )
    .get();

  const securityEventsResult = queryAuditLogs({ page: 1, limit: 25 });
  const recentSecurityEvents = (securityEventsResult.items || []).filter((item) =>
    [
      'LOGIN_FAILED',
      'ADMIN_PASSWORD_RESET',
      'ADMIN_RESET_CODE_ISSUED',
      'PASSWORD_RESET',
      'PASSWORD_CHANGED',
      'ACCOUNT_SUSPENDED',
      'ACCOUNT_RESTORED',
      'ACCOUNT_DEACTIVATED',
      'SESSIONS_REVOKED',
      'ROLE_CHANGED',
      'ROLE_PERMISSIONS_UPDATED',
      'SYSTEM_SETTINGS_UPDATED',
      'PERMISSION_DENIED',
      'SUPERADMIN_ACCESS_DENIED',
    ].includes(item.actionType)
  );

  const controls = [
    {
      id: 'authentication',
      name: 'Authentication System',
      status: 'ACTIVE',
      summary: `Session-based authentication with username/email lookup (${settings.allowRegistration ? 'public registration open' : 'public registration closed'}).`,
    },
    {
      id: 'session',
      name: 'Session Configuration',
      status: 'ACTIVE',
      summary: `SQLiteSessionStore, HttpOnly cookie, SameSite=${env.COOKIE_SAMESITE}, cookieSecure=${env.COOKIE_SECURE}, trustProxy=${env.TRUST_PROXY}, maxAge=${settings.sessionMaxAgeHours}h.`,
    },
    {
      id: 'csrf',
      name: 'CSRF Protection',
      status: 'ACTIVE',
      summary: 'Session-bound synchronizer token validated on mutating requests via crypto.timingSafeEqual.',
    },
    {
      id: 'rateLimiting',
      name: 'Rate Limiting',
      status: 'ACTIVE',
      summary: `Express rate limiters active (login max ${env.LOGIN_RATE_LIMIT_MAX} attempts / 15m, AI max ${env.AI_RATE_LIMIT_MAX}/min).`,
    },
    {
      id: 'passwordHashing',
      name: 'Password Hashing',
      status: 'ACTIVE',
      summary: `Adaptive bcrypt hashing active with cost factor ${env.BCRYPT_ROUNDS}; plaintext credentials are never stored.`,
    },
    {
      id: 'accountLockout',
      name: 'Automated Account Lockout',
      status: 'NOT_CONFIGURED',
      summary: 'Per-IP login rate limiting and manual admin suspension are active; automatic permanent per-account lockout thresholds are not configured.',
    },
    {
      id: 'maintenance',
      name: 'Maintenance Governance',
      status: settings.maintenanceMode ? 'WARNING' : 'ACTIVE',
      summary: settings.maintenanceMode
        ? 'Maintenance Mode is ON (non-Superadmin API routes are temporarily blocked).'
        : 'Normal operation (all active authenticated accounts permitted).',
    },
  ];

  const stats = {
    failedLoginsTotal: loginStats?.failedLoginsTotal || 0,
    failedLogins24h: loginStats?.failedLogins24h || 0,
    suspendedAccountsCount: accountCounts?.suspendedAccountsCount || 0,
    deactivatedAccountsCount: accountCounts?.deactivatedAccountsCount || 0,
    forcedPasswordUsersCount: forcedUsers.length,
    pendingResetRequestsCount: pendingRequests.filter((r) => r.status === 'pending').length,
    activeSessionsCount: totalActiveSessions,
  };

  return {
    controls,
    stats,
    recentSecurityEvents,
    pendingRequests,
    resetEvents,
    forcedUsers,
    activeSessionUsers,
    totalActiveSessions,
  };
}

export function getSystemStatusSummary() {
  const db = getDatabase();
  const dbHealthy = checkDatabaseHealth();
  const settings = getSystemSettings();
  const aiStatus = getAiProviderStatus();

  let appVersion = '0.1.0';
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(env.SERVER_ROOT, 'package.json'), 'utf8')
    );
    appVersion = pkg.version || appVersion;
  } catch {
    // Keep fallback version
  }

  const counts = db
    .prepare(
      `
      SELECT
        (SELECT COUNT(*) FROM users) AS usersCount,
        (SELECT COUNT(*) FROM transactions) AS transactionsCount,
        (SELECT COUNT(*) FROM categories) AS categoriesCount,
        (SELECT COUNT(*) FROM monthly_budgets) AS budgetsCount,
        (SELECT COUNT(*) FROM savings_goals) AS goalsCount,
        (SELECT COUNT(*) FROM audit_logs) AS auditLogsCount,
        (SELECT COUNT(*) FROM login_attempts) AS loginAttemptsCount,
        (SELECT COUNT(*) FROM sessions) AS sessionsCount
      `
    )
    .get();

  const totalDatabaseRecords =
    (counts?.usersCount || 0) +
    (counts?.transactionsCount || 0) +
    (counts?.categoriesCount || 0) +
    (counts?.budgetsCount || 0) +
    (counts?.goalsCount || 0) +
    (counts?.auditLogsCount || 0) +
    (counts?.loginAttemptsCount || 0) +
    (counts?.sessionsCount || 0);

  let backups = [];
  try {
    backups = listAvailableBackups();
  } catch {
    backups = [];
  }

  return {
    application: {
      name: 'Personal Finance Manager',
      version: appVersion,
      nodeVersion: process.version,
      environment: env.NODE_ENV,
      backendHost: env.HOST,
      backendPort: env.PORT,
      configuredPorts: {
        frontend: 5173,
        backend: env.PORT,
      },
    },
    health: {
      backend: 'healthy',
      database: dbHealthy ? 'connected' : 'disconnected',
      databaseType: 'SQLite (better-sqlite3)',
      uptimeSeconds: Math.round(process.uptime()),
    },
    databaseMetrics: {
      ...counts,
      totalDatabaseRecords,
    },
    settings,
    sessionConfig: {
      cookieName: env.SESSION_COOKIE_NAME,
      httpOnly: true,
      sameSite: env.COOKIE_SAMESITE,
      cookieSecure: env.COOKIE_SECURE,
      trustProxy: env.TRUST_PROXY,
      store: 'SQLiteSessionStore',
      maxAgeHours: settings.sessionMaxAgeHours,
    },
    aiConfig: {
      configuredProvider: aiStatus.configuredProvider,
      activeModel: aiStatus.activeModel,
      hasApiKey: aiStatus.hasApiKey,
      status: aiStatus.hasApiKey ? 'ACTIVE' : 'NOT_CONFIGURED',
      fallbackMode: 'Rule-based fallback active',
      allowCloudflareQuickTunnel: env.ALLOW_CLOUDFLARE_QUICK_TUNNEL,
    },
    backupStatus: {
      backupCount: backups.length,
      lastBackupAt: backups[0]?.createdAt || null,
      lastBackupFile: backups[0]?.filename || null,
    },
  };
}
