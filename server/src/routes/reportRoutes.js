import { Router } from 'express';
import { downloadExcelReport, downloadPdfReport } from '../controllers/reportController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();
router.use(requireAuth);

router.get('/excel', downloadExcelReport);
router.get('/pdf', downloadPdfReport);

export default router;
