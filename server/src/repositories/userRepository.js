import { deleteSessionsForUser, getDatabase } from '../config/database.js';
import { getPermissionsForRole } from './rbacRepository.js';
import { seedDefaultCategoriesForUser } from '../../database/seeds/defaultCategories.js';

export function countUsers() {
  const db = getDatabase();
  const row = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  return row?.count || 0;
}

export function countRegularUsers() {
  const db = getDatabase();
  const row = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role != 'superadmin'").get();
  return row?.count || 0;
}

export function countActiveSuperadmins() {
  const db = getDatabase();
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'superadmin' AND status = 'active'")
    .get();
  return row?.count || 0;
}

export function getPrimaryOwnerId() {
  const db = getDatabase();
  const row = db.prepare("SELECT MIN(id) AS ownerId FROM users WHERE role != 'superadmin'").get();
  return row?.ownerId ?? null;
}

function hydrateSafeUser(user) {
  if (!user) {
    return null;
  }
  const ownerId = getPrimaryOwnerId();
  return {
    ...user,
    mustChangePassword: Boolean(user.mustChangePassword),
    isSuperAdmin: user.role === 'superadmin',
    isAdmin: user.role === 'admin' || user.role === 'superadmin',
    permissions: getPermissionsForRole(user.role),
    isOwner: ownerId === user.id || user.role === 'superadmin',
  };
}

export function findUserById(id) {
  const db = getDatabase();
  const user = db
    .prepare(
      `
      SELECT id, username, name, email, role, status,
             must_change_password AS mustChangePassword,
             last_login_at AS lastLoginAt,
             currency, created_at AS createdAt, updated_at AS updatedAt
      FROM users
      WHERE id = ?
      `
    )
    .get(id);

  return hydrateSafeUser(user);
}

export function findUserByEmail(email) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, username, name, email, role, status,
             must_change_password AS mustChangePassword,
             last_login_at AS lastLoginAt,
             password_hash AS passwordHash, currency,
             created_at AS createdAt, updated_at AS updatedAt
      FROM users
      WHERE lower(email) = lower(?)
      `
    )
    .get(email);
}

export function findUserByUsername(username) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, username, name, email, role, status,
             must_change_password AS mustChangePassword,
             last_login_at AS lastLoginAt,
             password_hash AS passwordHash, currency,
             created_at AS createdAt, updated_at AS updatedAt
      FROM users
      WHERE lower(username) = lower(?)
      `
    )
    .get(username);
}

export function findUserByIdentifier(identifier) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, username, name, email, role, status,
             must_change_password AS mustChangePassword,
             last_login_at AS lastLoginAt,
             password_hash AS passwordHash, currency,
             created_at AS createdAt, updated_at AS updatedAt
      FROM users
      WHERE lower(email) = lower(?) OR lower(username) = lower(?)
      `
    )
    .get(identifier, identifier);
}

function generateUniqueUsernameFromEmail(db, email) {
  const rawPrefix = (email.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  const base = rawPrefix.length >= 3 ? rawPrefix.slice(0, 24) : `user_${rawPrefix || 'acc'}`;

  let candidate = base;
  let counter = 2;
  const checkStmt = db.prepare('SELECT 1 FROM users WHERE lower(username) = lower(?)');
  while (checkStmt.get(candidate)) {
    candidate = `${base.slice(0, 22)}_${counter}`;
    counter += 1;
  }
  return candidate;
}

export function createUser({
  username = null,
  name,
  email,
  passwordHash,
  role = 'user',
  status = 'active',
  mustChangePassword = false,
}) {
  const db = getDatabase();

  const createTx = db.transaction(() => {
    const resolvedUsername = username
      ? username.trim().toLowerCase()
      : generateUniqueUsernameFromEmail(db, email);

    const insertUser = db.prepare(
      `
      INSERT INTO users (
        username, name, email, password_hash, currency, role, status, must_change_password
      )
      VALUES (?, ?, ?, ?, 'INR', ?, ?, ?)
      `
    );
    const result = insertUser.run(
      resolvedUsername,
      name,
      email,
      passwordHash,
      role,
      status,
      mustChangePassword ? 1 : 0
    );
    const userId = Number(result.lastInsertRowid);

    db.prepare(
      `
      INSERT INTO app_settings (
        user_id, theme, currency, monthly_budget_limit_paise,
        budget_warning_pct, budget_critical_pct
      )
      VALUES (?, 'light', 'INR', 0, 75, 90)
      `
    ).run(userId);

    seedDefaultCategoriesForUser(db, userId);

    return findUserById(userId);
  });

  return createTx();
}

export function createInitialUser({ name, email, passwordHash }) {
  const db = getDatabase();

  const createTx = db.transaction(() => {
    const existingCount = countRegularUsers();
    if (existingCount > 0) {
      return null;
    }

    return createUser({ name, email, passwordHash });
  });

  return createTx();
}

export function updateUserPasswordHash(
  userId,
  passwordHash,
  { mustChangePassword = false } = {}
) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE users
    SET password_hash = ?,
        must_change_password = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
    `
  ).run(passwordHash, mustChangePassword ? 1 : 0, userId);
  deleteSessionsForUser(userId);
}

export function updateUserLastLogin(userId) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE users
    SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
    `
  ).run(userId);
}

export function updateUserProfileFields(userId, { username, name, email }) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE users
    SET username = ?,
        name = ?,
        email = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
    `
  ).run(username, name, email, userId);
  return findUserById(userId);
}

export function updateUserRole(userId, role) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE users
    SET role = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
    `
  ).run(role, userId);
  return findUserById(userId);
}

export function updateUserStatus(userId, status) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE users
    SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
    `
  ).run(status, userId);
  if (status !== 'active') {
    deleteSessionsForUser(userId);
  }
  return findUserById(userId);
}

export function createPasswordResetRequest(userId, resetCode, expiresAt) {
  const db = getDatabase();
  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE password_reset_requests
      SET status = 'expired'
      WHERE user_id = ? AND status = 'pending'
      `
    ).run(userId);

    const result = db
      .prepare(
        `
        INSERT INTO password_reset_requests (user_id, reset_code, status, expires_at)
        VALUES (?, ?, 'pending', ?)
        `
      )
      .run(userId, resetCode, expiresAt);

    return db
      .prepare(
        `
        SELECT id, user_id AS userId, reset_code AS resetCode, status,
               expires_at AS expiresAt, created_at AS createdAt
        FROM password_reset_requests
        WHERE id = ?
        `
      )
      .get(Number(result.lastInsertRowid));
  });

  return tx();
}

export function findValidPasswordResetRequest(userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, user_id AS userId, reset_code AS resetCode, status,
             expires_at AS expiresAt, created_at AS createdAt
      FROM password_reset_requests
      WHERE user_id = ?
        AND status = 'pending'
        AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      ORDER BY id DESC
      LIMIT 1
      `
    )
    .get(userId);
}

export function markPasswordResetRequestUsed(requestId, resolvedBy = null) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE password_reset_requests
    SET status = 'used',
        resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        resolved_by = ?
    WHERE id = ?
    `
  ).run(resolvedBy, requestId);
}

export function resolvePendingResetRequestsForUser(userId, resolvedBy = null) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE password_reset_requests
    SET status = 'used',
        resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        resolved_by = ?
    WHERE user_id = ? AND status = 'pending'
    `
  ).run(resolvedBy, userId);
}

export function getAppSettings(userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, user_id AS userId, theme, currency,
             monthly_budget_limit_paise AS monthlyBudgetLimitPaise,
             budget_warning_pct AS budgetWarningPct,
             budget_critical_pct AS budgetCriticalPct,
             updated_at AS updatedAt
      FROM app_settings
      WHERE user_id = ?
      `
    )
    .get(userId);
}

export function updateAppTheme(userId, theme) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE app_settings
    SET theme = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE user_id = ?
    `
  ).run(theme, userId);
  return getAppSettings(userId);
}

export function updateBudgetThresholdsSetting(userId, warningPct, criticalPct) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE app_settings
    SET budget_warning_pct = ?,
        budget_critical_pct = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE user_id = ?
    `
  ).run(warningPct, criticalPct, userId);
  return getAppSettings(userId);
}
