import { AppError } from '../middleware/errorMiddleware.js';
import {
  changeUserRoleByAdmin,
  changeUserStatusByAdmin,
  createUserAccountByAdmin,
  getAdminOverview,
  getAdminUserDetails,
  getRoleMatrixData,
  getSecurityData,
  getSingleSystemSettingData,
  getSystemSettingsSummaryData,
  issueAdminResetCode,
  listAuditLogsData,
  listLoginAttemptsData,
  listManagedUsers,
  resetUserPasswordByAdmin,
  revokeUserSessionsByAdmin,
  saveAdminRolePermissions,
  saveSystemSettings,
  updateUserProfileByAdmin,
} from '../services/adminService.js';
import {
  validateAdminResetPasswordPayload,
  validateAdminUsersQuery,
  validateAuditLogsQuery,
  validateCreateUserPayload,
  validateLoginAttemptsQuery,
  validateRolePermissionsPayload,
  validateSingleSystemSettingPayload,
  validateSystemSettingKey,
  validateSystemSettingsPayload,
  validateUpdateUserProfilePayload,
  validateUpdateUserRolePayload,
  validateUpdateUserStatusPayload,
} from '../validators/adminValidator.js';

function parseUserIdParam(raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError('Invalid user ID.', 400, 'INVALID_ID');
  }
  return id;
}

export function getOverview(_req, res) {
  res.json({ success: true, data: getAdminOverview() });
}

export function getUsers(req, res) {
  const query = validateAdminUsersQuery(req.query);
  res.json({ success: true, data: listManagedUsers(query) });
}

export function getUserProfile(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  res.json({ success: true, data: getAdminUserDetails(targetUserId) });
}

export async function createUser(req, res) {
  const payload = validateCreateUserPayload(req.body);
  const created = await createUserAccountByAdmin({ adminUser: req.user, payload, req });
  res.status(201).json({
    success: true,
    data: created,
    message: `Account created for ${created.email} (@${created.username}).`,
  });
}

export function updateUserProfile(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const payload = validateUpdateUserProfilePayload(req.body);
  const updated = updateUserProfileByAdmin({
    adminUser: req.user,
    targetUserId,
    payload,
    req,
  });
  res.json({
    success: true,
    data: updated,
    message: `Updated profile for ${updated.email}.`,
  });
}

export function updateUserRole(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const { role } = validateUpdateUserRolePayload(req.body);
  const updated = changeUserRoleByAdmin({
    adminUser: req.user,
    targetUserId,
    role,
    req,
  });
  res.json({
    success: true,
    data: updated,
    message: `Updated role for ${updated.email} to ${updated.role.toUpperCase()}.`,
  });
}

export function updateUserStatus(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const { status } = validateUpdateUserStatusPayload(req.body);
  const updated = changeUserStatusByAdmin({
    adminUser: req.user,
    targetUserId,
    status,
    req,
  });
  res.json({
    success: true,
    data: updated,
    message: `Account status for ${updated.email} is now "${updated.status}".`,
  });
}

export async function resetUserPassword(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const payload = validateAdminResetPasswordPayload(req.body);
  const data = await resetUserPasswordByAdmin({
    adminUser: req.user,
    targetUserId,
    mode: payload.mode,
    newPassword: payload.newPassword,
    forceChangeNextLogin: payload.forceChangeNextLogin,
    req,
  });

  res.json({
    success: true,
    data,
    message: data.temporaryPassword
      ? `Temporary password generated for ${data.user.email}. Copy and share it securely.`
      : `Password updated for ${data.user.email}.`,
  });
}

export function generateUserResetCode(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const data = issueAdminResetCode({ adminUser: req.user, targetUserId, req });
  res.status(201).json({
    success: true,
    data,
    message: `One-time reset code generated for ${data.userEmail}.`,
  });
}

export function revokeUserSessions(req, res) {
  const targetUserId = parseUserIdParam(req.params.id);
  const data = revokeUserSessionsByAdmin({ adminUser: req.user, targetUserId, req });
  res.json({
    success: true,
    data,
    message: `Revoked active sessions for ${data.email}.`,
  });
}

export function getRoles(_req, res) {
  res.json({ success: true, data: getRoleMatrixData() });
}

export function updateAdminRolePermissions(req, res) {
  const permissions = validateRolePermissionsPayload(req.body);
  const updated = saveAdminRolePermissions({ adminUser: req.user, permissions, req });
  res.json({
    success: true,
    data: updated,
    message: 'ADMIN role permissions updated.',
  });
}

export function getAuditLogs(req, res) {
  const query = validateAuditLogsQuery(req.query);
  res.json({ success: true, data: listAuditLogsData(query) });
}

export function getLoginAttempts(req, res) {
  const query = validateLoginAttemptsQuery(req.query);
  res.json({ success: true, data: listLoginAttemptsData(query) });
}

export function getSecurityCenter(_req, res) {
  res.json({ success: true, data: getSecurityData() });
}

export function getSystemSettingsOverview(_req, res) {
  res.json({ success: true, data: getSystemSettingsSummaryData() });
}

export function updateSystemSettingsOverview(req, res) {
  const payload = validateSystemSettingsPayload(req.body);
  const data = saveSystemSettings({ adminUser: req.user, payload, req });
  res.json({
    success: true,
    data,
    message: 'System settings saved successfully.',
  });
}

export function getSystemSettingByKey(req, res) {
  const key = validateSystemSettingKey(req.params.key);
  if (!key) {
    throw new AppError('Unknown or restricted system setting key.', 400, 'INVALID_SETTING_KEY');
  }
  res.json({ success: true, data: getSingleSystemSettingData(key) });
}

export function updateSystemSettingByKey(req, res) {
  const key = validateSystemSettingKey(req.params.key);
  if (!key) {
    throw new AppError('Unknown or restricted system setting key.', 400, 'INVALID_SETTING_KEY');
  }
  const payload = validateSingleSystemSettingPayload(key, req.body);
  const data = saveSystemSettings({ adminUser: req.user, payload, req });
  res.json({
    success: true,
    data: {
      key,
      value: data.settings[key],
      summary: data,
    },
    message: `Updated system setting "${key}".`,
  });
}
