import { Router } from 'express';
import { getCategoryAnalysis, getMonthlyAnalysis } from '../controllers/analyticsController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();
router.use(requireAuth);

router.get('/monthly', getMonthlyAnalysis);
router.get('/categories', getCategoryAnalysis);

export default router;
