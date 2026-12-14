import { Router } from 'express';
import { getDashboardOverview } from '../controllers/dashboardController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();
router.use(requireAuth);

router.get('/summary', getDashboardOverview);
router.get('/overview', getDashboardOverview);

export default router;
