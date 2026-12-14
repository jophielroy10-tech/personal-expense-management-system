import { Router } from 'express';
import {
  createUser,
  generateUserResetCode,
  getAuditLogs,
  getLoginAttempts,
  getOverview,
  getRoles,
  getSecurityCenter,
  getSystemSettingByKey,
  getSystemSettingsOverview,
  getUserProfile,
  getUsers,
  resetUserPassword,
  revokeUserSessions,
  updateAdminRolePermissions,
  updateSystemSettingByKey,
  updateSystemSettingsOverview,
  updateUserProfile,
  updateUserRole,
  updateUserStatus,
} from '../controllers/adminController.js';
import {
  requireAuth,
  requirePermission,
  requireSuperAdmin,
} from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';

const router = Router();
router.use(requireAuth);
router.use(verifyCsrfToken);

router.get('/overview', requireSuperAdmin, getOverview);
router.get('/users', requirePermission('admin:users:read'), getUsers);
router.post('/users', requirePermission('admin:users:create'), createUser);
router.get('/users/:id', requirePermission('admin:users:read'), getUserProfile);
router.put('/users/:id', requirePermission('admin:users:update'), updateUserProfile);
router.patch('/users/:id/role', requireSuperAdmin, updateUserRole);
router.patch('/users/:id/status', requirePermission('admin:users:status'), updateUserStatus);
router.post('/users/:id/password', requirePermission('admin:users:password'), resetUserPassword);
router.post('/users/:id/reset-code', requirePermission('admin:users:password'), generateUserResetCode);
router.post('/users/:id/revoke-sessions', requirePermission('admin:sessions:revoke'), revokeUserSessions);

router.get('/roles', requireSuperAdmin, getRoles);
router.put('/roles/admin/permissions', requireSuperAdmin, updateAdminRolePermissions);

router.get('/audit-logs', requirePermission('admin:audit:read'), getAuditLogs);
router.get('/login-attempts', requirePermission('admin:audit:read'), getLoginAttempts);
router.get('/security', requirePermission('admin:audit:read'), getSecurityCenter);

router.get('/system-settings', requireSuperAdmin, getSystemSettingsOverview);
router.put('/system-settings', requireSuperAdmin, updateSystemSettingsOverview);
router.get('/system-settings/:key', requireSuperAdmin, getSystemSettingByKey);
router.put('/system-settings/:key', requireSuperAdmin, updateSystemSettingByKey);

export default router;
