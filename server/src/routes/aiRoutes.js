import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import {
  applyBudgetRecommendation,
  deleteChatSessionHandler,
  dismissAlert,
  getAdvisorOverview,
  getAiStatus,
  getAlerts,
  getBudgetAdvice,
  getChatSessionHandler,
  getPredictions,
  listChatSessionsHandler,
  markAlertRead,
  markAllAlertsRead,
  postChatMessage,
} from '../controllers/aiController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.AI_RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'AI_RATE_LIMIT_EXCEEDED',
        message: 'Too many AI requests. Please wait a moment before trying again.',
      },
    });
  },
});

router.get('/status', getAiStatus);
router.get('/advisor', aiRateLimiter, getAdvisorOverview);
router.get('/predictions', getPredictions);
router.get('/budget-recommendations', getBudgetAdvice);
router.post('/budget-recommendations/apply', applyBudgetRecommendation);

router.get('/alerts', getAlerts);
router.patch('/alerts/:id/read', markAlertRead);
router.patch('/alerts/:id/dismiss', dismissAlert);
router.post('/alerts/mark-all-read', markAllAlertsRead);

router.get('/chat/sessions', listChatSessionsHandler);
router.get('/chat/sessions/:id', getChatSessionHandler);
router.delete('/chat/sessions/:id', deleteChatSessionHandler);
router.post('/chat', aiRateLimiter, postChatMessage);

export default router;
