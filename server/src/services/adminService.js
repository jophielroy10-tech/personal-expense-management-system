import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { deleteSessionsForUser } from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorMiddleware.js';
import {
  getAdminDashboardOverviewData,
  getAdminUserSecurityProfile,
  getSecurityCenterData,
  getSystemStatusSummary,
  queryManagedUsers,
} from '../repositories/adminRepository.js';
import {
  recordAuditLog,
  recordPasswordResetEvent,
  queryAuditLogs,
  queryLoginAttempts,
} from '../repositories/auditRepository.js';
import { getRolePermissionMatrix, updateAdminPermissions } from '../repositories/rbacRepository.js';
import { getSystemSettings, updateSystemSettings } from '../repositories/systemSettingsRepository.js';
import {
  countActiveSuperadmins,
  createPasswordResetRequest,
  createUser,
  findUserByEmail,
  findUserById,
  findUserByUsername,
  resolvePendingResetRequestsForUser,
  updateUserPasswordHash,
  updateUserProfileFields,
  updateUserRole,
  updateUserStatus,
} from '../repositories/userRepository.js';

export function getAdminOverview() {
  return getAdminDashboardOverviewData();
}

export function listManagedUsers(query) {
  return queryManagedUsers(query);
}

export function getAdminUserDetails(targetUserId) {
  const profile = getAdminUserSecurityProfile(targetUserId);
  if (!profile) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }
  return profile;
}

export async function createUserAccountByAdmin({ adminUser, payload, req }) {
  if (payload.role !== 'user' && adminUser.role !== 'superadmin') {
    throw new AppError(
      'Only Superadmin can create Admin or Superadmin accounts.',
      403,
      'SUPERADMIN_REQUIRED'
    );
  }

  if (findUserByEmail(payload.email)) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_ALREADY_EXISTS');
  }
  if (payload.username && findUserByUsername(payload.username)) {
    throw new AppError('That username is already taken.', 409, 'USERNAME_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_ROUNDS);
  const created = createUser({
    username: payload.username || null,
    name: payload.name,
    email: payload.email,
    passwordHash,
    role: payload.role,
    status: payload.status,
    mustChangePassword: payload.mustChangePassword,
  });

  recordAuditLog({
    userId: created.id,
    adminId: adminUser.id,
    actionType: 'USER_CREATED_BY_ADMIN',
    status: 'success',
    req,
    metadata: {
      username: created.username,
      role: created.role,
      accountStatus: created.status,
      mustChangePassword: created.mustChangePassword,
    },
  });

  return created;
}

export function updateUserProfileByAdmin({ adminUser, targetUserId, payload, req }) {
  const existing = findUserById(targetUserId);
  if (!existing) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  if (existing.role === 'superadmin' && adminUser.role !== 'superadmin') {
    throw new AppError(
      'Only Superadmin can modify a Superadmin account.',
      403,
      'SUPERADMIN_REQUIRED'
    );
  }

  const emailOwner = findUserByEmail(payload.email);
  if (emailOwner && emailOwner.id !== targetUserId) {
    throw new AppError('Another account already uses that email.', 409, 'EMAIL_ALREADY_EXISTS');
  }

  const usernameOwner = findUserByUsername(payload.username);
  if (usernameOwner && usernameOwner.id !== targetUserId) {
    throw new AppError('Another account already uses that username.', 409, 'USERNAME_ALREADY_EXISTS');
  }

  const updated = updateUserProfileFields(targetUserId, payload);

  recordAuditLog({
    userId: updated.id,
    adminId: adminUser.id,
    actionType: 'USER_PROFILE_UPDATED',
    status: 'success',
    req,
    metadata: {
      username: updated.username,
      emailChanged: existing.email !== updated.email,
    },
  });

  return updated;
}

export function changeUserRoleByAdmin({ adminUser, targetUserId, role, req }) {
  const target = findUserById(targetUserId);
  if (!target) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  if (adminUser.id === targetUserId && role !== 'superadmin') {
    throw new AppError(
      'Superadmin cannot downgrade or remove their own Superadmin role.',
      400,
      'CANNOT_DOWNGRADE_SELF'
    );
  }

  if (target.role === 'superadmin' && role !== 'superadmin' && countActiveSuperadmins() <= 1) {
    throw new AppError(
      'Cannot downgrade the last active Superadmin account.',
      400,
      'LAST_SUPERADMIN_PROTECTED'
    );
  }

  const previousRole = target.role;
  const updated = updateUserRole(targetUserId, role);

  recordAuditLog({
    userId: updated.id,
    adminId: adminUser.id,
    actionType: 'ROLE_CHANGED',
    status: 'success',
    req,
    metadata: { fromRole: previousRole, toRole: role },
  });

  return updated;
}

export function changeUserStatusByAdmin({ adminUser, targetUserId, status, req }) {
  const target = findUserById(targetUserId);
  if (!target) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  if (target.role !== 'user' && adminUser.role !== 'superadmin') {
    throw new AppError(
      'Only Superadmin can change the status of Admin or Superadmin accounts.',
      403,
      'SUPERADMIN_REQUIRED'
    );
  }

  if (adminUser.id === targetUserId && status !== 'active') {
    throw new AppError(
      'You cannot suspend or deactivate your own active Superadmin account.',
      400,
      'CANNOT_LOCK_SELF'
    );
  }

  if (target.role === 'superadmin' && status !== 'active' && countActiveSuperadmins() <= 1) {
    throw new AppError(
      'Cannot suspend or deactivate the last active Superadmin account.',
      400,
      'LAST_SUPERADMIN_PROTECTED'
    );
  }

  const previousStatus = target.status;
  const updated = updateUserStatus(targetUserId, status);

  let actionType = 'ACCOUNT_STATUS_CHANGED';
  if (status === 'suspended') actionType = 'ACCOUNT_SUSPENDED';
  else if (status === 'deactivated') actionType = 'ACCOUNT_DEACTIVATED';
  else if (previousStatus === 'suspended' && status === 'active') actionType = 'ACCOUNT_RESTORED';
  else if (status === 'active') actionType = 'ACCOUNT_ACTIVATED';

  recordAuditLog({
    userId: updated.id,
    adminId: adminUser.id,
    actionType,
    status: 'success',
    req,
    metadata: { fromStatus: previousStatus, toStatus: status, sessionsRevoked: status !== 'active' },
  });

  return updated;
}

export async function resetUserPasswordByAdmin({
  adminUser,
  targetUserId,
  mode = 'custom',
  newPassword,
  forceChangeNextLogin = true,
  req,
}) {
  const target = findUserById(targetUserId);
  if (!target) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  if (target.role === 'superadmin' && adminUser.role !== 'superadmin') {
    throw new AppError(
      'Only Superadmin can reset a Superadmin password.',
      403,
      'SUPERADMIN_REQUIRED'
    );
  }

  let temporaryPassword = null;
  let effectivePassword = newPassword;
  let effectiveForceChange = Boolean(forceChangeNextLogin);
  let method = 'admin_direct';

  if (mode === 'temporary') {
    temporaryPassword = `Pfm!${crypto.randomBytes(6).toString('base64url')}`;
    effectivePassword = temporaryPassword;
    effectiveForceChange = true;
    method = 'admin_temp_password';
  }

  const passwordHash = await bcrypt.hash(effectivePassword, env.BCRYPT_ROUNDS);
  updateUserPasswordHash(targetUserId, passwordHash, {
    mustChangePassword: effectiveForceChange,
  });
  resolvePendingResetRequestsForUser(targetUserId, adminUser.id);

  recordPasswordResetEvent({
    userId: targetUserId,
    initiatedByAdminId: adminUser.id,
    method,
    forceChangeNextLogin: effectiveForceChange,
    status: 'completed',
  });

  recordAuditLog({
    userId: targetUserId,
    adminId: adminUser.id,
    actionType: 'ADMIN_PASSWORD_RESET',
    status: 'success',
    req,
    metadata: { method, forceChangeNextLogin: effectiveForceChange, sessionsRevoked: true },
  });

  return {
    user: findUserById(targetUserId),
    ...(temporaryPassword ? { temporaryPassword } : {}),
  };
}

export function issueAdminResetCode({ adminUser, targetUserId, req }) {
  const target = findUserById(targetUserId);
  if (!target) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }
  if (target.role === 'superadmin') {
    throw new AppError(
      'Reset codes cannot be issued for Superadmin accounts.',
      400,
      'SUPERADMIN_RESET_CODE_NOT_ALLOWED'
    );
  }

  const resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const created = createPasswordResetRequest(target.id, resetCode, expiresAt);

  recordPasswordResetEvent({
    userId: target.id,
    initiatedByAdminId: adminUser.id,
    method: 'admin_reset_code',
    status: 'requested',
  });

  recordAuditLog({
    userId: target.id,
    adminId: adminUser.id,
    actionType: 'ADMIN_RESET_CODE_ISSUED',
    status: 'success',
    req,
    metadata: { expiresAt },
  });

  return {
    ...created,
    userEmail: target.email,
    userName: target.name,
  };
}

export function revokeUserSessionsByAdmin({ adminUser, targetUserId, req }) {
  const target = findUserById(targetUserId);
  if (!target) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }
  if (adminUser.id === targetUserId) {
    throw new AppError(
      'Use Sign out to end your own active Superadmin session.',
      400,
      'CANNOT_REVOKE_OWN_SESSION'
    );
  }
  if (target.role === 'superadmin' && adminUser.role !== 'superadmin') {
    throw new AppError('Only Superadmin can revoke Superadmin sessions.', 403, 'SUPERADMIN_REQUIRED');
  }

  deleteSessionsForUser(targetUserId);

  recordAuditLog({
    userId: targetUserId,
    adminId: adminUser.id,
    actionType: 'SESSIONS_REVOKED',
    status: 'success',
    req,
  });

  return { revokedForUserId: targetUserId, email: target.email };
}

export function getRoleMatrixData() {
  return getRolePermissionMatrix();
}

export function saveAdminRolePermissions({ adminUser, permissions, req }) {
  const updated = updateAdminPermissions(permissions);
  recordAuditLog({
    adminId: adminUser.id,
    actionType: 'ROLE_PERMISSIONS_UPDATED',
    status: 'success',
    req,
    metadata: { updatedKeys: Object.keys(permissions) },
  });
  return updated;
}

export function listAuditLogsData(query) {
  return queryAuditLogs(query);
}

export function listLoginAttemptsData(query) {
  return queryLoginAttempts(query);
}

export function getSecurityData() {
  return getSecurityCenterData();
}

export function getSystemSettingsSummaryData() {
  return getSystemStatusSummary();
}

export function getSingleSystemSettingData(key) {
  const settings = getSystemSettings();
  return {
    key,
    value: settings[key],
    updatedAt: settings.updatedAt,
  };
}

export function saveSystemSettings({ adminUser, payload, req }) {
  const updated = updateSystemSettings({
    ...payload,
    updatedBy: adminUser.id,
  });
  recordAuditLog({
    adminId: adminUser.id,
    actionType: 'SYSTEM_SETTINGS_UPDATED',
    status: 'success',
    req,
    metadata: {
      allowRegistration: updated.allowRegistration,
      maintenanceMode: updated.maintenanceMode,
      sessionMaxAgeHours: updated.sessionMaxAgeHours,
    },
  });
  return getSystemStatusSummary();
}
