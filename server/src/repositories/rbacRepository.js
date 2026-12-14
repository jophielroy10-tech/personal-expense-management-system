import { getDatabase } from '../config/database.js';

export const SUPERADMIN_ONLY_PERMISSIONS = new Set([
  'admin:overview:read',
  'admin:roles:manage',
  'admin:system:manage',
  'admin:backup:manage',
]);

export const GRANTABLE_ADMIN_PERMISSIONS = [
  {
    key: 'admin:users:read',
    label: 'View User Profiles & Sessions',
    description: 'Search, filter, and inspect user profiles and active session counts.',
  },
  {
    key: 'admin:users:create',
    label: 'Create User Accounts',
    description: 'Provision new standard user accounts.',
  },
  {
    key: 'admin:users:update',
    label: 'Edit User Profiles & Usernames',
    description: 'Update user full names, usernames, and email addresses.',
  },
  {
    key: 'admin:users:status',
    label: 'Manage Account Status',
    description: 'Suspend, restore, activate, or deactivate standard user accounts.',
  },
  {
    key: 'admin:users:password',
    label: 'Initiate Password Resets',
    description: 'Reset user passwords and require password change at next login.',
  },
  {
    key: 'admin:sessions:revoke',
    label: 'Revoke Active Sessions',
    description: 'Force sign-out active user sessions.',
  },
  {
    key: 'admin:audit:read',
    label: 'View Audit Logs & Login Monitoring',
    description: 'Inspect audit trails and login attempt monitoring.',
  },
];

export const GRANTABLE_ADMIN_KEYS = new Set(GRANTABLE_ADMIN_PERMISSIONS.map((p) => p.key));
export const USER_FINANCE_PERMISSIONS = ['own:finance:read', 'own:finance:write'];

export function getPermissionsForRole(role) {
  if (role === 'superadmin') {
    return [
      ...GRANTABLE_ADMIN_PERMISSIONS.map((p) => p.key),
      ...Array.from(SUPERADMIN_ONLY_PERMISSIONS),
      ...USER_FINANCE_PERMISSIONS,
    ];
  }

  if (role === 'admin') {
    const db = getDatabase();
    const rows = db
      .prepare(
        `
        SELECT permission
        FROM role_permissions
        WHERE role = 'admin' AND enabled = 1
        ORDER BY permission ASC
        `
      )
      .all();

    const granted = rows
      .map((r) => r.permission)
      .filter((perm) => GRANTABLE_ADMIN_KEYS.has(perm) && !SUPERADMIN_ONLY_PERMISSIONS.has(perm));

    return Array.from(new Set([...granted, ...USER_FINANCE_PERMISSIONS]));
  }

  return [...USER_FINANCE_PERMISSIONS];
}

export function roleHasPermission(role, permission) {
  if (role === 'superadmin') {
    return true;
  }
  if (SUPERADMIN_ONLY_PERMISSIONS.has(permission)) {
    return false;
  }
  return getPermissionsForRole(role).includes(permission);
}

export function getRolePermissionMatrix() {
  const db = getDatabase();
  const rows = db
    .prepare(
      `
      SELECT role, permission, enabled, updated_at AS updatedAt
      FROM role_permissions
      ORDER BY role ASC, permission ASC
      `
    )
    .all();

  const adminEnabledSet = new Set(
    rows.filter((r) => r.role === 'admin' && r.enabled === 1).map((r) => r.permission)
  );

  return {
    roles: [
      {
        role: 'superadmin',
        label: 'SUPERADMIN',
        description:
          'Full system administration, role governance, user lifecycle control, audit visibility, system settings, and database backup access.',
        permissions: getPermissionsForRole('superadmin'),
        editable: false,
      },
      {
        role: 'admin',
        label: 'ADMIN',
        description:
          'Delegated administrative role. Restricted strictly to explicitly granted permissions; cannot access Superadmin-only role or system controls.',
        permissions: GRANTABLE_ADMIN_PERMISSIONS.map((item) => ({
          ...item,
          enabled: adminEnabledSet.has(item.key),
        })),
        editable: true,
      },
      {
        role: 'user',
        label: 'USER',
        description:
          'Standard account isolated strictly to personal finances (transactions, budgets, savings goals, reports, and AI advisor).',
        permissions: USER_FINANCE_PERMISSIONS,
        editable: false,
      },
    ],
    superadminOnlyPermissions: Array.from(SUPERADMIN_ONLY_PERMISSIONS),
    grantableAdminPermissions: GRANTABLE_ADMIN_PERMISSIONS,
  };
}

export function updateAdminPermissions(permissionFlags) {
  const db = getDatabase();
  const upsertStmt = db.prepare(
    `
    INSERT INTO role_permissions (role, permission, enabled, updated_at)
    VALUES ('admin', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(role, permission) DO UPDATE SET
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
    `
  );

  const tx = db.transaction(() => {
    for (const def of GRANTABLE_ADMIN_PERMISSIONS) {
      if (Object.prototype.hasOwnProperty.call(permissionFlags, def.key)) {
        upsertStmt.run(def.key, permissionFlags[def.key] ? 1 : 0);
      }
    }
  });

  tx();
  return getRolePermissionMatrix();
}
