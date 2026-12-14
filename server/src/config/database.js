import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import Database from 'better-sqlite3';
import session from 'express-session';
import { env, validateSuperadminPasswordStrength } from './env.js';
import { seedDefaultCategoriesForUser } from '../../database/seeds/defaultCategories.js';

let dbInstance = null;
let currentDbPath = null;

const REQUIRED_BACKUP_TABLES = [
  'users',
  'categories',
  'transactions',
  'monthly_budgets',
  'savings_goals',
  'goal_contributions',
  'app_settings',
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const migrationsDir = path.join(env.SERVER_ROOT, 'database', 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    return;
  }

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const isAppliedStmt = db.prepare('SELECT 1 FROM schema_migrations WHERE filename = ?');
  const markAppliedStmt = db.prepare('INSERT INTO schema_migrations (filename) VALUES (?)');

  for (const filename of migrationFiles) {
    const alreadyApplied = isAppliedStmt.get(filename);
    if (alreadyApplied) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    const applyMigration = db.transaction(() => {
      db.exec(sql);
      markAppliedStmt.run(filename);
    });
    applyMigration();
  }
}

export function initDatabase(customDbPath = null, options = {}) {
  const targetPath = customDbPath || env.DB_PATH;

  if (dbInstance && !customDbPath) {
    return dbInstance;
  }

  if (dbInstance && customDbPath) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }

  if (targetPath !== ':memory:') {
    const dbDir = path.dirname(targetPath);
    fs.mkdirSync(dbDir, { recursive: true });
    fs.accessSync(dbDir, fs.constants.R_OK | fs.constants.W_OK);
    if (fs.existsSync(targetPath)) {
      fs.accessSync(targetPath, fs.constants.R_OK | fs.constants.W_OK);
    }
  }

  const db = new Database(targetPath);
  try {
    if (targetPath !== ':memory:') {
      const journalMode = db.pragma('journal_mode = WAL', { simple: true });
      if (String(journalMode || '').toLowerCase() !== 'wal') {
        throw new Error(`SQLite WAL journal mode could not be enabled (active mode: ${journalMode}).`);
      }
    }
    db.pragma('busy_timeout = 5000');

    // Keep foreign_keys OFF while running schema table-rebuild migrations so ON DELETE CASCADE
    // does not fire during ALTER/DROP swaps; re-enable and verify immediately after.
    db.pragma('foreign_keys = OFF');
    runMigrations(db);
    db.pragma('foreign_keys = ON');

    const fkViolations = db.pragma('foreign_key_check');
    if (Array.isArray(fkViolations) && fkViolations.length > 0) {
      throw new Error(`Foreign key integrity check failed after migrations: ${JSON.stringify(fkViolations[0])}`);
    }

    ensureSuperAdminAccount(db, options);

    dbInstance = db;
    currentDbPath = targetPath;
    return dbInstance;
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

function ensureSuperAdminAccount(db, options = {}) {
  const email = (options?.superadminEmail || env.SUPERADMIN_EMAIL).toLowerCase();
  const existingByEmail = db
    .prepare('SELECT id, role FROM users WHERE lower(email) = lower(?)')
    .get(email);

  if (existingByEmail) {
    if (existingByEmail.role !== 'superadmin') {
      db.prepare("UPDATE users SET role = 'superadmin' WHERE id = ?").run(existingByEmail.id);
    }
    return existingByEmail.id;
  }

  const existingSuperadmin = db
    .prepare("SELECT id FROM users WHERE lower(role) = 'superadmin' LIMIT 1")
    .get();
  if (existingSuperadmin) {
    return existingSuperadmin.id;
  }

  const rawPassword =
    options?.superadminPassword !== undefined
      ? String(options.superadminPassword || '').trim()
      : process.env.SUPERADMIN_PASSWORD?.trim() || env.SUPERADMIN_PASSWORD;

  const validatedPassword = validateSuperadminPasswordStrength(rawPassword);
  const passwordHash = bcrypt.hashSync(validatedPassword, env.BCRYPT_ROUNDS);
  const createTx = db.transaction(() => {
    const result = db
      .prepare(
        `
        INSERT INTO users (username, name, email, password_hash, currency, role, status)
        VALUES (?, ?, ?, ?, 'INR', 'superadmin', 'active')
        `
      )
      .run('superadmin', 'Super Admin', email, passwordHash);

    const userId = Number(result.lastInsertRowid);
    db.prepare(
      `
      INSERT OR IGNORE INTO app_settings (
        user_id, theme, currency, monthly_budget_limit_paise,
        budget_warning_pct, budget_critical_pct
      )
      VALUES (?, 'light', 'INR', 0, 75, 90)
      `
    ).run(userId);
    seedDefaultCategoriesForUser(db, userId);
    return userId;
  });

  return createTx();
}

export function deleteSessionsForUser(userId) {
  const db = getDatabase();
  const rows = db.prepare('SELECT sid, sess FROM sessions').all();
  const deleteStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.sess);
      if (parsed?.userId === userId) {
        deleteStmt.run(row.sid);
      }
    } catch {
      // Skip malformed session payload
    }
  }
}

export function getDatabase() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function getActiveDbPath() {
  return currentDbPath || env.DB_PATH;
}

export function checkDatabaseHealth() {
  const db = getDatabase();
  const row = db.prepare('SELECT 1 AS ok').get();
  return row?.ok === 1;
}

export function closeDatabase() {
  if (dbInstance) {
    try {
      if (!dbInstance.readonly && currentDbPath && currentDbPath !== ':memory:') {
        dbInstance.pragma('wal_checkpoint(TRUNCATE)');
      }
    } catch {
      // Best-effort WAL flush before closing connection
    }
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }
}

export async function createOnlineBackup(destinationPath) {
  const db = getDatabase();
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  await db.backup(destinationPath);
  return destinationPath;
}

export function validateBackupFile(candidatePath) {
  if (!fs.existsSync(candidatePath)) {
    throw new Error('Backup file does not exist.');
  }

  const stats = fs.statSync(candidatePath);
  if (!stats.isFile() || stats.size < 100) {
    throw new Error('Backup file is empty or invalid.');
  }

  const headerBuf = Buffer.alloc(16);
  const fd = fs.openSync(candidatePath, 'r');
  try {
    fs.readSync(fd, headerBuf, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }

  if (headerBuf.toString('utf8') !== 'SQLite format 3\0') {
    throw new Error('File is not a valid SQLite 3 database.');
  }

  let testDb = null;
  try {
    testDb = new Database(candidatePath, { readonly: true, fileMustExist: true });
    const integrity = testDb.prepare('PRAGMA integrity_check').get();
    if (integrity?.integrity_check !== 'ok') {
      throw new Error('SQLite integrity check failed on backup file.');
    }

    const tables = new Set(
      testDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name)
    );

    for (const requiredTable of REQUIRED_BACKUP_TABLES) {
      if (!tables.has(requiredTable)) {
        throw new Error(`Backup database is missing required table "${requiredTable}".`);
      }
    }

    const userCountRow = testDb.prepare('SELECT COUNT(*) AS count FROM users').get();
    if ((userCountRow?.count || 0) < 1) {
      throw new Error('Backup must contain at least one user account.');
    }
  } finally {
    if (testDb) {
      testDb.close();
    }
  }
}

export async function restoreFromValidatedBackup(validatedBackupPath, recoveryBackupPath) {
  const activeDbPath = getActiveDbPath();
  if (activeDbPath === ':memory:') {
    throw new Error('Cannot overwrite an in-memory database.');
  }

  validateBackupFile(validatedBackupPath);

  await createOnlineBackup(recoveryBackupPath);
  closeDatabase();

  const removeSidecars = () => {
    for (const suffix of ['-wal', '-shm']) {
      const sidecarPath = `${activeDbPath}${suffix}`;
      if (fs.existsSync(sidecarPath)) {
        fs.unlinkSync(sidecarPath);
      }
    }
  };

  try {
    removeSidecars();
    fs.copyFileSync(validatedBackupPath, activeDbPath);
    initDatabase(activeDbPath);
    if (!checkDatabaseHealth()) {
      throw new Error('Restored database failed health verification.');
    }
  } catch (restoreError) {
    try {
      closeDatabase();
      removeSidecars();
      fs.copyFileSync(recoveryBackupPath, activeDbPath);
      initDatabase(activeDbPath);
    } catch (rollbackError) {
      throw new Error(
        `Restore failed (${restoreError.message}) and rollback failed (${rollbackError.message}).`
      );
    }
    throw restoreError;
  }
}

export class SQLiteSessionStore extends session.Store {
  constructor() {
    super();
    this.defaultTtlMs = 7 * 24 * 60 * 60 * 1000;
  }

  #getExpirationTimestamp(sessData) {
    if (sessData?.cookie?.expires) {
      const parsed = new Date(sessData.cookie.expires).getTime();
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    if (Number.isFinite(sessData?.cookie?.maxAge)) {
      return Date.now() + sessData.cookie.maxAge;
    }
    return Date.now() + this.defaultTtlMs;
  }

  get(sid, callback) {
    try {
      const db = getDatabase();
      const row = db
        .prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?')
        .get(sid);

      if (!row) {
        return callback(null, null);
      }

      if (row.expires_at <= Date.now()) {
        db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
        return callback(null, null);
      }

      return callback(null, JSON.parse(row.sess));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, sessData, callback) {
    try {
      const db = getDatabase();
      const expiresAt = this.#getExpirationTimestamp(sessData);
      const serialized = JSON.stringify(sessData);

      db.prepare(
        `
        INSERT INTO sessions (sid, sess, expires_at)
        VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET
          sess = excluded.sess,
          expires_at = excluded.expires_at
        `
      ).run(sid, serialized, expiresAt);

      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
      return callback?.(null);
    } catch (error) {
      return callback?.(error);
    }
  }

  destroy(sid, callback) {
    try {
      const db = getDatabase();
      db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      return callback?.(null);
    } catch (error) {
      return callback?.(error);
    }
  }

  touch(sid, sessData, callback) {
    try {
      const db = getDatabase();
      const expiresAt = this.#getExpirationTimestamp(sessData);
      db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?').run(expiresAt, sid);
      return callback?.(null);
    } catch (error) {
      return callback?.(error);
    }
  }
}
