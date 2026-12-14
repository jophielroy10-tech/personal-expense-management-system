import { Router } from 'express';
import { getSuggestions } from '../controllers/suggestionController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();
router.use(requireAuth);

router.get('/', getSuggestions);

export default router;
