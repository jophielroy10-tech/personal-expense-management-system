import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import {
  analyzeReceiptUpload,
  confirmScannedExpenses,
  getReceiptDocumentDetails,
  listScanHistory,
  previewReceiptDocument,
  reanalyzeReceiptDocument,
  removeReceiptDocument,
} from '../controllers/scannerController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { parseScannerUpload } from '../middleware/uploadMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

const scannerLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Math.max(30, env.AI_RATE_LIMIT_MAX),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'SCANNER_RATE_LIMIT_EXCEEDED',
        message: 'Too many document scans. Please wait a moment before scanning again.',
      },
    });
  },
});

router.post('/analyze', scannerLimiter, parseScannerUpload, analyzeReceiptUpload);
router.post('/confirm', confirmScannedExpenses);
router.get('/history', listScanHistory);
router.post('/documents/:id/reanalyze', scannerLimiter, reanalyzeReceiptDocument);
router.get('/documents/:id/preview', previewReceiptDocument);
router.delete('/documents/:id', removeReceiptDocument);
router.get('/:id', getReceiptDocumentDetails);
router.delete('/:id', removeReceiptDocument);

export default router;
