import express, { Router } from 'express';
import {
  createBackup,
  downloadBackup,
  getBackups,
  restoreFromSavedBackup,
  restoreFromUploadedBackup,
} from '../controllers/backupController.js';
import { requireAuth, requireOwner } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(requireOwner);
router.use(verifyCsrfToken);

router.get('/', getBackups);
router.post('/', createBackup);
router.get('/download/:filename', downloadBackup);
router.post('/restore', restoreFromSavedBackup);
router.post(
  '/restore-upload',
  express.raw({ type: 'application/octet-stream', limit: '50mb' }),
  restoreFromUploadedBackup
);

export default router;
