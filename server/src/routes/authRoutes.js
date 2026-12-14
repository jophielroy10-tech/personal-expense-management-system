import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import {
  changePassword,
  forgotPassword,
  getAuthStatus,
  getCurrentUser,
  login,
  logout,
  registerAccount,
  resetPassword,
  setupAccount,
  updateThemePreference,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many login attempts. Please try again later.',
      },
    });
  },
});

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Math.max(10, env.LOGIN_RATE_LIMIT_MAX),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many registration attempts. Please try again later.',
      },
    });
  },
});

router.get('/status', getAuthStatus);
router.post('/setup', verifyCsrfToken, setupAccount);
router.post('/register', registerLimiter, verifyCsrfToken, registerAccount);
router.post('/login', loginLimiter, verifyCsrfToken, login);
router.post('/forgot-password', loginLimiter, verifyCsrfToken, forgotPassword);
router.post('/reset-password', loginLimiter, verifyCsrfToken, resetPassword);
router.post('/change-password', loginLimiter, verifyCsrfToken, changePassword);
router.post('/logout', requireAuth, verifyCsrfToken, logout);
router.get('/me', requireAuth, getCurrentUser);
router.put('/theme', requireAuth, verifyCsrfToken, updateThemePreference);

export default router;
