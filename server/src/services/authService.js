import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorMiddleware.js';
import { recordPasswordResetEvent } from '../repositories/auditRepository.js';
import { getSystemSettings } from '../repositories/systemSettingsRepository.js';
import {
  countRegularUsers,
  createInitialUser,
  createPasswordResetRequest,
  createUser,
  findUserByEmail,
  findUserById,
  findUserByIdentifier,
  findUserByUsername,
  findValidPasswordResetRequest,
  getAppSettings,
  markPasswordResetRequestUsed,
  resolvePendingResetRequestsForUser,
  updateAppTheme,
  updateUserLastLogin,
  updateUserPasswordHash,
} from '../repositories/userRepository.js';

export function isSetupRequired() {
  return countRegularUsers() === 0;
}

export async function setupInitialAccount({ username = null, name, email, password }) {
  if (countRegularUsers() > 0) {
    throw new AppError(
      'Initial account setup has already been completed. Use registration to create additional accounts.',
      403,
      'REGISTRATION_DISABLED'
    );
  }

  if (username && findUserByUsername(username)) {
    throw new AppError('That username is already taken.', 409, 'USERNAME_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  const createdUser = createInitialUser({ username, name, email, passwordHash });

  if (!createdUser) {
    throw new AppError(
      'Initial account setup has already been completed. Use registration to create additional accounts.',
      403,
      'REGISTRATION_DISABLED'
    );
  }

  return createdUser;
}

export async function registerUserAccount({ username = null, name, email, password }) {
  const sysSettings = getSystemSettings();
  if (!sysSettings.allowRegistration) {
    throw new AppError(
      'New user registration is currently disabled by the Superadmin.',
      403,
      'REGISTRATION_DISABLED'
    );
  }

  if (sysSettings.maintenanceMode) {
    throw new AppError(sysSettings.maintenanceMessage, 503, 'MAINTENANCE_MODE');
  }

  const existingUser = findUserByEmail(email);
  if (existingUser) {
    throw new AppError(
      'An account with this email address already exists. Please sign in instead.',
      409,
      'EMAIL_ALREADY_EXISTS'
    );
  }

  if (username && findUserByUsername(username)) {
    throw new AppError('That username is already taken.', 409, 'USERNAME_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  try {
    return createUser({ username, name, email, passwordHash });
  } catch (error) {
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new AppError(
        'An account with that email or username already exists.',
        409,
        'EMAIL_ALREADY_EXISTS'
      );
    }
    throw error;
  }
}

export async function authenticateUser({ email, identifier, password }) {
  const lookup = (identifier || email || '').trim().toLowerCase();
  const userRecord = findUserByIdentifier(lookup);
  if (!userRecord) {
    throw new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(password, userRecord.passwordHash);
  if (!isMatch) {
    const err = new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
    err.auditUserId = userRecord.id;
    throw err;
  }

  if (userRecord.status === 'suspended') {
    const err = new AppError(
      'Your account is temporarily suspended. Please contact the Superadmin.',
      403,
      'ACCOUNT_SUSPENDED'
    );
    err.auditUserId = userRecord.id;
    throw err;
  }

  if (userRecord.status === 'deactivated') {
    const err = new AppError(
      'This account has been permanently deactivated.',
      403,
      'ACCOUNT_DEACTIVATED'
    );
    err.auditUserId = userRecord.id;
    throw err;
  }

  const sysSettings = getSystemSettings();
  if (sysSettings.maintenanceMode && userRecord.role !== 'superadmin') {
    const err = new AppError(sysSettings.maintenanceMessage, 503, 'MAINTENANCE_MODE');
    err.auditUserId = userRecord.id;
    throw err;
  }

  updateUserLastLogin(userRecord.id);
  return findUserById(userRecord.id);
}

export function getUserProfileWithSettings(userId) {
  const user = findUserById(userId);
  if (!user) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }
  const settings = getAppSettings(userId);
  return {
    ...user,
    settings,
  };
}

export function updateUserThemePreference(userId, theme) {
  if (!['light', 'dark', 'system'].includes(theme)) {
    throw new AppError('Invalid theme selection.', 400, 'VALIDATION_ERROR');
  }
  return updateAppTheme(userId, theme);
}

export function requestPasswordReset(email) {
  const userRecord = findUserByEmail(email);
  if (userRecord && userRecord.role !== 'superadmin' && userRecord.status === 'active') {
    const resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    createPasswordResetRequest(userRecord.id, resetCode, expiresAt);
    recordPasswordResetEvent({
      userId: userRecord.id,
      method: 'forgot_request',
      forceChangeNextLogin: false,
      status: 'requested',
    });
  }

  return {
    submitted: true,
    expiresInMinutes: 30,
  };
}

export async function resetPasswordWithCode({ email, resetCode, newPassword }) {
  const userRecord = findUserByEmail(email);
  if (!userRecord || userRecord.role === 'superadmin') {
    throw new AppError(
      'Invalid or expired reset code. Request a new code or ask the Superadmin to reset your password.',
      400,
      'INVALID_RESET_CODE'
    );
  }

  const validRequest = findValidPasswordResetRequest(userRecord.id);
  if (!validRequest) {
    recordPasswordResetEvent({
      userId: userRecord.id,
      method: 'reset_code_redeem',
      status: 'failed',
    });
    throw new AppError(
      'Invalid or expired reset code. Request a new code or ask the Superadmin to reset your password.',
      400,
      'INVALID_RESET_CODE'
    );
  }

  const expectedBuf = Buffer.from(validRequest.resetCode.toUpperCase(), 'utf8');
  const actualBuf = Buffer.from(resetCode.trim().toUpperCase(), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    recordPasswordResetEvent({
      userId: userRecord.id,
      method: 'reset_code_redeem',
      status: 'failed',
    });
    throw new AppError('Invalid or expired reset code.', 400, 'INVALID_RESET_CODE');
  }

  const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  updateUserPasswordHash(userRecord.id, passwordHash, { mustChangePassword: false });
  markPasswordResetRequestUsed(validRequest.id, userRecord.id);
  recordPasswordResetEvent({
    userId: userRecord.id,
    method: 'reset_code_redeem',
    forceChangeNextLogin: false,
    status: 'completed',
  });
  return findUserById(userRecord.id);
}

export async function changeUserPassword({ email, currentPassword, newPassword }) {
  const userRecord = findUserByEmail(email);
  if (!userRecord) {
    throw new AppError('Invalid email or current password.', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(currentPassword, userRecord.passwordHash);
  if (!isMatch) {
    recordPasswordResetEvent({
      userId: userRecord.id,
      method: 'self_change',
      status: 'failed',
    });
    throw new AppError('Invalid email or current password.', 401, 'INVALID_CREDENTIALS');
  }

  const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  updateUserPasswordHash(userRecord.id, passwordHash, { mustChangePassword: false });
  resolvePendingResetRequestsForUser(userRecord.id, userRecord.id);
  recordPasswordResetEvent({
    userId: userRecord.id,
    method: 'self_change',
    forceChangeNextLogin: false,
    status: 'completed',
  });
  return findUserById(userRecord.id);
}
