import { findUserById, countUsers } from '../repositories/userRepository.js';
import { recordAuditLog } from '../repositories/auditRepository.js';
import { roleHasPermission } from '../repositories/rbacRepository.js';
import { getSystemSettings } from '../repositories/systemSettingsRepository.js';

const MAINTENANCE_ALLOWED_PATHS = new Set(['/api/auth/me', '/api/auth/logout']);
const FORCE_PW_ALLOWED_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/change-password',
]);

export function requireAuth(req, res, next) {
  const userId = req.session?.userId;
  if (!userId) {
    const setupRequired = countUsers() === 0;
    return res.status(401).json({
      success: false,
      authenticated: false,
      setupRequired,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required. Please log in.',
      },
    });
  }

  const user = findUserById(userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({
      success: false,
      authenticated: false,
      setupRequired: countUsers() === 0,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Session is no longer valid. Please log in again.',
      },
    });
  }

  if (user.status === 'suspended' || user.status === 'deactivated') {
    req.session.destroy(() => {});
    return res.status(403).json({
      success: false,
      authenticated: false,
      error: {
        code: user.status === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_DEACTIVATED',
        message:
          user.status === 'suspended'
            ? 'Your account has been temporarily suspended by an administrator.'
            : 'Your account has been deactivated.',
      },
    });
  }

  const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
  const systemSettings = getSystemSettings();
  if (
    systemSettings.maintenanceMode &&
    user.role !== 'superadmin' &&
    !MAINTENANCE_ALLOWED_PATHS.has(cleanPath)
  ) {
    return res.status(503).json({
      success: false,
      maintenanceMode: true,
      error: {
        code: 'MAINTENANCE_MODE',
        message: systemSettings.maintenanceMessage,
      },
    });
  }

  if (user.mustChangePassword && !FORCE_PW_ALLOWED_PATHS.has(cleanPath)) {
    return res.status(403).json({
      success: false,
      mustChangePassword: true,
      error: {
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'You must change your password before continuing.',
      },
    });
  }

  req.user = user;
  return next();
}

export function requireOwner(req, res, next) {
  if (!req.user?.isOwner && !req.user?.isSuperAdmin) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'OWNER_ONLY_ACTION',
        message: 'Only the primary workspace owner or Superadmin can manage database backups.',
      },
    });
  }
  return next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user?.isSuperAdmin || req.user?.role !== 'superadmin') {
    recordAuditLog({
      userId: req.user?.id || null,
      actionType: 'SUPERADMIN_ACCESS_DENIED',
      status: 'denied',
      req,
      metadata: { path: (req.originalUrl || '').split('?')[0], role: req.user?.role || 'unknown' },
    });
    return res.status(403).json({
      success: false,
      error: {
        code: 'SUPERADMIN_REQUIRED',
        message: 'Superadmin privileges are required for this action.',
      },
    });
  }
  return next();
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user || !roleHasPermission(req.user.role, permission)) {
      recordAuditLog({
        userId: req.user?.id || null,
        actionType: 'PERMISSION_DENIED',
        status: 'denied',
        req,
        metadata: {
          permission,
          path: (req.originalUrl || '').split('?')[0],
          role: req.user?.role || 'unknown',
        },
      });
      return res.status(403).json({
        success: false,
        error: {
          code: 'PERMISSION_DENIED',
          message: `Missing required permission (${permission}).`,
        },
      });
    }
    return next();
  };
}
