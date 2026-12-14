import { Router } from 'express';
import {
  addGoalContribution,
  createGoal,
  deleteGoal,
  deleteGoalContribution,
  getGoalById,
  getGoals,
  updateGoal,
  updateGoalContribution,
} from '../controllers/goalController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

router.get('/', getGoals);
router.post('/', createGoal);
router.get('/:id', getGoalById);
router.put('/:id', updateGoal);
router.delete('/:id', deleteGoal);

router.post('/:id/contributions', addGoalContribution);
router.put('/:id/contributions/:contributionId', updateGoalContribution);
router.delete('/:id/contributions/:contributionId', deleteGoalContribution);

export default router;
