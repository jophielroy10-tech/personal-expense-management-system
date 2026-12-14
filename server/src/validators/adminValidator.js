import { z } from 'zod';
import { parseOrThrow } from '../middleware/errorMiddleware.js';
import { GRANTABLE_ADMIN_KEYS } from '../repositories/rbacRepository.js';

const usernameRegex = /^[a-zA-Z0-9._-]{3,32}$/;
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const adminUsersQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(''),
  role: z.enum(['all', 'superadmin', 'admin', 'user']).optional().default('all'),
  status: z.enum(['all', 'active', 'suspended', 'deactivated']).optional().default('all'),
  sortBy: z.enum(['createdAt', 'lastLoginAt', 'name', 'username']).optional().default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(5).max(100).optional().default(10),
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(usernameRegex, 'Username must be 3-32 characters (letters, numbers, ., _, -).')
    .optional(),
  name: z
    .string({ error: 'Full name is required.' })
    .trim()
    .min(2, 'Name must be at least 2 characters long.')
    .max(80, 'Name cannot exceed 80 characters.'),
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
  password: z
    .string({ error: 'Password is required.' })
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password cannot exceed 128 characters.'),
  role: z.enum(['user', 'admin', 'superadmin']).optional().default('user'),
  status: z.enum(['active', 'suspended']).optional().default('active'),
  mustChangePassword: z.boolean().optional().default(false),
});

const updateUserProfileSchema = z.object({
  username: z
    .string({ error: 'Username is required.' })
    .trim()
    .toLowerCase()
    .regex(usernameRegex, 'Username must be 3-32 characters (letters, numbers, ., _, -).'),
  name: z
    .string({ error: 'Full name is required.' })
    .trim()
    .min(2, 'Name must be at least 2 characters long.')
    .max(80, 'Name cannot exceed 80 characters.'),
  email: z
    .string({ error: 'Email is required.' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address.'),
});

const updateUserRoleSchema = z.object({
  role: z.enum(['user', 'admin', 'superadmin']),
});

const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'suspended', 'deactivated']),
});

const adminResetPasswordSchema = z
  .object({
    mode: z.enum(['custom', 'temporary']).optional().default('custom'),
    newPassword: z.string().min(8).max(128).optional(),
    forceChangeNextLogin: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'custom' && (!data.newPassword || data.newPassword.length < 8)) {
      ctx.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'New password must be at least 8 characters long.',
      });
    }
  });

const auditLogsQuerySchema = z.object({
  userId: z.coerce.number().int().positive().optional(),
  actionType: z.string().trim().max(64).optional().default('all'),
  status: z.enum(['all', 'success', 'failure', 'denied']).optional().default('all'),
  startDate: z.string().trim().regex(isoDateRegex).optional(),
  endDate: z.string().trim().regex(isoDateRegex).optional(),
  sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(5).max(100).optional().default(20),
});

const loginAttemptsQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(''),
  username: z.string().trim().max(80).optional().default(''),
  success: z.enum(['all', 'true', 'false', '1', '0']).optional().default('all'),
  startDate: z.string().trim().regex(isoDateRegex).optional(),
  endDate: z.string().trim().regex(isoDateRegex).optional(),
  sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(5).max(100).optional().default(20),
});

const rolePermissionsSchema = z.object({
  permissions: z.record(z.string(), z.boolean()).superRefine((perms, ctx) => {
    for (const [key, enabled] of Object.entries(perms)) {
      if (!GRANTABLE_ADMIN_KEYS.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: enabled
            ? `Permission "${key}" is restricted to Superadmin and cannot be granted to ADMIN.`
            : `Unknown or non-delegable permission key "${key}".`,
        });
      }
    }
  }),
});

const systemSettingsSchema = z.object({
  allowRegistration: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().trim().min(5).max(240).optional(),
  sessionMaxAgeHours: z.coerce.number().int().min(1).max(720).optional(),
});

export function validateAdminUsersQuery(query) {
  return parseOrThrow(adminUsersQuerySchema, query);
}

export function validateCreateUserPayload(body) {
  return parseOrThrow(createUserSchema, body);
}

export function validateUpdateUserProfilePayload(body) {
  return parseOrThrow(updateUserProfileSchema, body);
}

export function validateUpdateUserRolePayload(body) {
  return parseOrThrow(updateUserRoleSchema, body);
}

export function validateUpdateUserStatusPayload(body) {
  return parseOrThrow(updateUserStatusSchema, body);
}

export function validateAdminResetPasswordPayload(body) {
  return parseOrThrow(adminResetPasswordSchema, body);
}

export function validateAuditLogsQuery(query) {
  return parseOrThrow(auditLogsQuerySchema, query);
}

export function validateLoginAttemptsQuery(query) {
  const parsed = parseOrThrow(loginAttemptsQuerySchema, query);
  return {
    ...parsed,
    search: parsed.search || parsed.username || '',
  };
}

export const APPROVED_SYSTEM_SETTING_KEYS = new Set([
  'allowRegistration',
  'maintenanceMode',
  'maintenanceMessage',
  'sessionMaxAgeHours',
]);

export function validateSystemSettingKey(key) {
  const normalized = String(key || '').trim();
  if (!APPROVED_SYSTEM_SETTING_KEYS.has(normalized)) {
    return null;
  }
  return normalized;
}

export function validateSingleSystemSettingPayload(key, body) {
  const valueSchemas = {
    allowRegistration: z.object({ value: z.boolean() }),
    maintenanceMode: z.object({ value: z.boolean() }),
    maintenanceMessage: z.object({ value: z.string().trim().min(5).max(240) }),
    sessionMaxAgeHours: z.object({ value: z.coerce.number().int().min(1).max(720) }),
  };
  const schema = valueSchemas[key];
  const parsed = parseOrThrow(schema, { value: body?.value });
  return { [key]: parsed.value };
}

export function validateRolePermissionsPayload(body) {
  const parsed = parseOrThrow(rolePermissionsSchema, body);
  const filtered = {};
  for (const [key, val] of Object.entries(parsed.permissions)) {
    if (GRANTABLE_ADMIN_KEYS.has(key)) {
      filtered[key] = Boolean(val);
    }
  }
  return filtered;
}

export function validateSystemSettingsPayload(body) {
  return parseOrThrow(systemSettingsSchema, body);
}
