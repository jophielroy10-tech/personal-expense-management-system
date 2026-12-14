import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import {
  createDatabaseBackup,
  listAvailableBackups,
  resolveSafeBackupPath,
  restoreDatabaseFromBackupFile,
  restoreDatabaseFromUploadBuffer,
} from '../services/backupService.js';

const restoreSchema = z.object({
  filename: z.string({ error: 'Backup filename is required.' }).trim().min(1),
});

export function getBackups(_req, res) {
  const backups = listAvailableBackups();
  res.json({
    success: true,
    data: backups,
  });
}

export async function createBackup(_req, res) {
  const backup = await createDatabaseBackup();
  res.status(201).json({
    success: true,
    data: backup,
    message: `Backup created safely as ${backup.filename}.`,
  });
}

export function downloadBackup(req, res) {
  const safePath = resolveSafeBackupPath(req.params.filename);
  res.download(safePath, req.params.filename);
}

export async function restoreFromSavedBackup(req, res) {
  const { filename } = parseOrThrow(restoreSchema, req.body);
  const result = await restoreDatabaseFromBackupFile(filename);
  res.json({
    success: true,
    data: result,
    message: `Database restored from ${filename}. Recovery snapshot saved as ${result.recoveryBackup}.`,
  });
}

export async function restoreFromUploadedBackup(req, res) {
  const result = await restoreDatabaseFromUploadBuffer(req.body);
  res.json({
    success: true,
    data: result,
    message: `Database restored from uploaded backup. Recovery snapshot saved as ${result.recoveryBackup}.`,
  });
}
