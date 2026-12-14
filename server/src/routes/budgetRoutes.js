import { Router } from 'express';
import {
  createBudget,
  deleteBudget,
  getBudgets,
  getMonthlyBudget,
  updateBudget,
  updateBudgetThresholds,
  updateMonthlyBudget,
} from '../controllers/budgetController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

router.get('/monthly', getMonthlyBudget);
router.put('/monthly', updateMonthlyBudget);
router.put('/thresholds', updateBudgetThresholds);

router.get('/', getBudgets);
router.post('/', createBudget);
router.put('/:id', updateBudget);
router.delete('/:id', deleteBudget);

export default router;
