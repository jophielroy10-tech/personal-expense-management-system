import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ensureCsrfToken } from '../middleware/csrfMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import { recordAuditLog, recordLoginAttempt } from '../repositories/auditRepository.js';
import { getSystemSettings } from '../repositories/systemSettingsRepository.js';
import { findUserByEmail, findUserByIdentifier } from '../repositories/userRepository.js';
import {
  authenticateUser,
  changeUserPassword,
  getUserProfileWithSettings,
  isSetupRequired,
  registerUserAccount,
  requestPasswordReset,
  resetPasswordWithCode,
  setupInitialAccount,
  updateUserThemePreference,
} from '../services/authService.js';
import {
  validateChangePasswordPayload,
  validateForgotPasswordPayload,
  validateLoginPayload,
  validateResetPasswordPayload,
  validateSetupPayload,
} from '../validators/authValidator.js';

function establishAuthenticatedSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        return reject(regenErr);
      }
      req.session.userId = userId;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      return req.session.save((saveErr) => {
        if (saveErr) {
          return reject(saveErr);
        }
        return resolve(req.session.csrfToken);
      });
    });
  });
}

export function getAuthStatus(req, res, next) {
  const token = ensureCsrfToken(req);
  const authenticated = Boolean(req.session?.userId);
  const setupRequired = isSetupRequired();
  const sysSettings = getSystemSettings();

  req.session.save((err) => {
    if (err) {
      return next(err);
    }
    return res.json({
      success: true,
      setupRequired,
      allowRegistration: sysSettings.allowRegistration,
      maintenanceMode: sysSettings.maintenanceMode,
      maintenanceMessage: sysSettings.maintenanceMode ? sysSettings.maintenanceMessage : '',
      authenticated,
      csrfToken: token,
    });
  });
}

export async function setupAccount(req, res) {
  const validated = validateSetupPayload(req.body);
  const user = await setupInitialAccount(validated);
  const csrfToken = await establishAuthenticatedSession(req, user.id);
  const profile = getUserProfileWithSettings(user.id);

  recordUserActivity({
    userId: user.id,
    actorEmail: user.email,
    action: 'ACCOUNT_SETUP',
    category: 'account',
    details: `Initial workspace setup completed for ${user.name}`,
    req,
  });
  recordAuditLog({
    userId: user.id,
    actionType: 'USER_REGISTERED',
    status: 'success',
    req,
    metadata: { username: user.username, role: user.role, mode: 'initial_setup' },
  });

  res.status(201).json({
    success: true,
    user: profile,
    csrfToken,
  });
}

export async function registerAccount(req, res) {
  const validated = validateSetupPayload(req.body);
  const user = await registerUserAccount(validated);
  const csrfToken = await establishAuthenticatedSession(req, user.id);
  const profile = getUserProfileWithSettings(user.id);

  recordUserActivity({
    userId: user.id,
    actorEmail: user.email,
    action: 'ACCOUNT_REGISTERED',
    category: 'account',
    details: `New user account registered: ${user.name} (${user.email})`,
    req,
  });
  recordAuditLog({
    userId: user.id,
    actionType: 'USER_REGISTERED',
    status: 'success',
    req,
    metadata: { username: user.username, role: user.role, mode: 'self_registration' },
  });

  res.status(201).json({
    success: true,
    user: profile,
    csrfToken,
  });
}

export async function login(req, res) {
  const validated = validateLoginPayload(req.body);
  let user;
  try {
    user = await authenticateUser(validated);
  } catch (err) {
    const existing = findUserByIdentifier(validated.identifier);
    recordLoginAttempt({
      userId: err.auditUserId || existing?.id || null,
      identifier: validated.identifier,
      success: false,
      failureReason: err.code || 'LOGIN_FAILED',
      req,
    });
    recordUserActivity({
      userId: err.auditUserId || existing?.id || null,
      actorEmail: existing?.email || validated.identifier,
      action: 'LOGIN_FAILED',
      category: 'security',
      details: `Failed login attempt (${err.code || 'INVALID_CREDENTIALS'})`,
      req,
    });
    recordAuditLog({
      userId: err.auditUserId || existing?.id || null,
      actionType: 'LOGIN_FAILED',
      status: 'failure',
      req,
      metadata: { identifier: validated.identifier, reason: err.code || 'INVALID_CREDENTIALS' },
    });
    throw err;
  }

  const csrfToken = await establishAuthenticatedSession(req, user.id);
  const profile = getUserProfileWithSettings(user.id);

  recordLoginAttempt({
    userId: user.id,
    identifier: validated.identifier,
    success: true,
    req,
  });
  recordUserActivity({
    userId: user.id,
    actorEmail: user.email,
    action: 'LOGIN_SUCCESS',
    category: 'auth',
    details: `Signed in as ${user.email}`,
    req,
  });
  recordAuditLog({
    userId: user.id,
    actionType: 'LOGIN_SUCCESS',
    status: 'success',
    req,
    metadata: { username: user.username, role: user.role },
  });

  res.json({
    success: true,
    user: profile,
    csrfToken,
  });
}

export function logout(req, res, next) {
  const actorId = req.user?.id || req.session?.userId || null;
  const actorEmail = req.user?.email || '';
  req.session.destroy((err) => {
    if (err) {
      return next(err);
    }
    if (actorId) {
      recordUserActivity({
        userId: actorId,
        actorEmail,
        action: 'LOGOUT',
        category: 'auth',
        details: `Signed out${actorEmail ? ` (${actorEmail})` : ''}`,
        req,
      });
      recordAuditLog({
        userId: actorId,
        actionType: 'LOGOUT',
        status: 'success',
        req,
      });
    }
    const isSecureCookie =
      env.COOKIE_SECURE === 'auto' ? Boolean(req.secure) : Boolean(env.COOKIE_SECURE);
    res.clearCookie(env.SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: env.COOKIE_SAMESITE,
      secure: isSecureCookie,
      path: '/',
    });
    return res.json({
      success: true,
      message: 'Logged out successfully.',
    });
  });
}

export function getCurrentUser(req, res, next) {
  const csrfToken = ensureCsrfToken(req);
  const profile = getUserProfileWithSettings(req.user.id);

  req.session.save((err) => {
    if (err) {
      return next(err);
    }
    return res.json({
      success: true,
      authenticated: true,
      user: profile,
      csrfToken,
    });
  });
}

export function updateThemePreference(req, res) {
  const settings = updateUserThemePreference(req.user.id, req.body?.theme);
  res.json({
    success: true,
    settings,
  });
}

export function forgotPassword(req, res) {
  const { email } = validateForgotPasswordPayload(req.body);
  const result = requestPasswordReset(email);
  const existing = findUserByEmail(email);
  if (existing && existing.role !== 'superadmin') {
    recordUserActivity({
      userId: existing.id,
      actorEmail: existing.email,
      action: 'PASSWORD_RESET_REQUESTED',
      category: 'security',
      details: `Requested password reset code for ${existing.email}`,
      req,
    });
    recordAuditLog({
      userId: existing.id,
      actionType: 'PASSWORD_RESET_REQUESTED',
      status: 'success',
      req,
    });
  }
  res.json({
    success: true,
    ...result,
    message:
      'If an account exists for that email, a reset request has been sent to the Superadmin. Enter the one-time reset code below once shared.',
  });
}

export async function resetPassword(req, res) {
  const validated = validateResetPasswordPayload(req.body);
  const updatedUser = await resetPasswordWithCode(validated);
  recordUserActivity({
    userId: updatedUser.id,
    actorEmail: updatedUser.email,
    action: 'PASSWORD_RESET_WITH_CODE',
    category: 'security',
    details: `Reset password using one-time code for ${updatedUser.email}`,
    req,
  });
  recordAuditLog({
    userId: updatedUser.id,
    actionType: 'PASSWORD_RESET',
    status: 'success',
    req,
    metadata: { method: 'reset_code' },
  });
  res.json({
    success: true,
    message: 'Your password has been updated. You can now sign in with your new password.',
  });
}

export async function changePassword(req, res) {
  let effectiveEmail = req.body?.email;
  if (!effectiveEmail && req.session?.userId) {
    const { findUserById } = await import('../repositories/userRepository.js');
    const sessionUser = findUserById(req.session.userId);
    effectiveEmail = sessionUser?.email;
  }
  const validated = validateChangePasswordPayload({
    ...req.body,
    email: effectiveEmail,
  });
  const user = await changeUserPassword(validated);
  recordUserActivity({
    userId: user.id,
    actorEmail: user.email,
    action: 'PASSWORD_CHANGED',
    category: 'security',
    details: `User changed password for ${user.email}`,
    req,
  });
  recordAuditLog({
    userId: user.id,
    actionType: 'PASSWORD_CHANGED',
    status: 'success',
    req,
    metadata: { method: 'self_change' },
  });

  if (req.session?.userId === user.id) {
    const csrfToken = await establishAuthenticatedSession(req, user.id);
    const profile = getUserProfileWithSettings(user.id);
    return res.json({
      success: true,
      user: profile,
      csrfToken,
      message: 'Password changed successfully.',
    });
  }

  return res.json({
    success: true,
    message: 'Password changed successfully. Please sign in with your new password.',
  });
}
