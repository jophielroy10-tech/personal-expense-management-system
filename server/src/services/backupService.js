import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createOnlineBackup,
  restoreFromValidatedBackup,
  validateBackupFile,
} from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorMiddleware.js';

const SAFE_BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.db$/;

export function getBackupsDirectory() {
  const configured = process.env.BACKUPS_DIR?.trim();
  const dir = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.resolve(env.SERVER_ROOT, configured)
    : env.BACKUPS_DIR;

  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err) {
    throw new AppError(
      `Backup storage directory is not writable or inaccessible (${err.code || err.message}).`,
      500,
      'BACKUP_STORAGE_UNAVAILABLE'
    );
  }
  return dir;
}

function buildTimestampTag() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export function resolveSafeBackupPath(filename) {
  if (typeof filename !== 'string' || !SAFE_BACKUP_FILENAME_RE.test(filename)) {
    throw new AppError('Invalid backup filename.', 400, 'INVALID_BACKUP_FILENAME');
  }
  const backupsDir = path.resolve(getBackupsDirectory());
  const resolved = path.resolve(backupsDir, filename);

  if (!resolved.startsWith(`${backupsDir}${path.sep}`)) {
    throw new AppError('Access to backup path denied.', 403, 'INVALID_BACKUP_PATH');
  }
  return resolved;
}

export function listAvailableBackups() {
  const backupsDir = getBackupsDirectory();
  const entries = fs.readdirSync(backupsDir, { withFileTypes: true });

  const files = entries
    .filter((entry) => entry.isFile() && SAFE_BACKUP_FILENAME_RE.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(backupsDir, entry.name);
      const stats = fs.statSync(fullPath);
      return {
        filename: entry.name,
        sizeBytes: stats.size,
        createdAt: stats.mtime.toISOString(),
        isRecovery: entry.name.startsWith('pre-restore-recovery-'),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return files;
}

export async function createDatabaseBackup() {
  const backupsDir = getBackupsDirectory();
  const filename = `pfm-backup-${buildTimestampTag()}-${Date.now().toString().slice(-4)}.db`;
  const destinationPath = path.join(backupsDir, filename);

  await createOnlineBackup(destinationPath);
  const stats = fs.statSync(destinationPath);

  return {
    filename,
    sizeBytes: stats.size,
    createdAt: stats.mtime.toISOString(),
    location: path.basename(backupsDir),
  };
}

export async function restoreDatabaseFromBackupFile(filename) {
  const backupPath = resolveSafeBackupPath(filename);
  if (!fs.existsSync(backupPath)) {
    throw new AppError('Backup file was not found.', 404, 'BACKUP_NOT_FOUND');
  }

  try {
    validateBackupFile(backupPath);
  } catch (err) {
    throw new AppError(`Invalid backup file: ${err.message}`, 400, 'INVALID_BACKUP_FILE');
  }

  const backupsDir = getBackupsDirectory();
  const recoveryFilename = `pre-restore-recovery-${buildTimestampTag()}-${Date.now()
    .toString()
    .slice(-4)}.db`;
  const recoveryPath = path.join(backupsDir, recoveryFilename);

  await restoreFromValidatedBackup(backupPath, recoveryPath);

  return {
    restoredFrom: filename,
    recoveryBackup: recoveryFilename,
    databaseHealth: true,
  };
}

export async function restoreDatabaseFromUploadBuffer(fileBuffer) {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length < 100) {
    throw new AppError(
      'Uploaded file is empty or not a valid SQLite backup.',
      400,
      'INVALID_BACKUP_UPLOAD'
    );
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-restore-'));
  const stagedPath = path.join(tempDir, 'uploaded-backup.db');

  try {
    fs.writeFileSync(stagedPath, fileBuffer);

    try {
      validateBackupFile(stagedPath);
    } catch (err) {
      throw new AppError(`Invalid SQLite backup file: ${err.message}`, 400, 'INVALID_BACKUP_FILE');
    }

    const backupsDir = getBackupsDirectory();
    const recoveryFilename = `pre-restore-recovery-${buildTimestampTag()}-${Date.now()
      .toString()
      .slice(-4)}.db`;
    const recoveryPath = path.join(backupsDir, recoveryFilename);

    await restoreFromValidatedBackup(stagedPath, recoveryPath);

    return {
      restoredFrom: 'uploaded-file.db',
      recoveryBackup: recoveryFilename,
      databaseHealth: true,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
