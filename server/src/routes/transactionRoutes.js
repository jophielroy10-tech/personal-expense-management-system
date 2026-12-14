import { Router } from 'express';
import {
  createCategory,
  createTransaction,
  deleteTransaction,
  listCategories,
  listTransactions,
  updateTransaction,
} from '../controllers/transactionController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

router.get('/', listTransactions);
router.post('/', createTransaction);
router.put('/:id', updateTransaction);
router.delete('/:id', deleteTransaction);

export const categoryRouter = Router();
categoryRouter.use(requireAuth);
categoryRouter.use(verifyCsrfToken);
categoryRouter.get('/', listCategories);
categoryRouter.post('/', createCategory);

export default router;
