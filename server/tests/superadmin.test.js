import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, getDatabase, initDatabase } from '../src/config/database.js';
import { env } from '../src/config/env.js';

const TEST_SA_PASSWORD = 'TestOnly#SuperAdmin!2026';

function createSessionClient(baseUrl) {
  const cookies = new Map();
  let csrfToken = '';

  async function request(endpoint, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (cookies.size > 0) {
      headers.Cookie = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }

    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      method,
      headers,
    });

    const rawSetCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const rawCookie of rawSetCookies) {
      const [pair] = rawCookie.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const value = pair.slice(eqIdx + 1).trim();
        if (!value || rawCookie.toLowerCase().includes('expires=thu, 01 jan 1970')) {
          cookies.delete(name);
        } else {
          cookies.set(name, value);
        }
      }
    }

    const body = await res.json().catch(() => null);
    if (body?.csrfToken) {
      csrfToken = body.csrfToken;
    }

    return { status: res.status, headers: res.headers, body };
  }

  return { request };
}

test('Advanced Superadmin Control Panel: RBAC, User Lifecycle, Password Security, Privacy Isolation & System Governance', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-superadmin-test-'));
  initDatabase(path.join(tmpDir, 'test.db'), { superadminPassword: TEST_SA_PASSWORD });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const today = new Date().toISOString().slice(0, 10);
  const monthKey = today.slice(0, 7);

  const alpha = createSessionClient(baseUrl);
  const bravo = createSessionClient(baseUrl);
  const superAdmin = createSessionClient(baseUrl);
  const delegatedAdmin = createSessionClient(baseUrl);
  const attacker = createSessionClient(baseUrl);

  const healthRes = await attacker.request('/api/health');
  assert.equal(healthRes.status, 200);
  assert.ok(healthRes.body.capabilities.includes('advanced-superadmin'));

  for (const unauthAdminRoute of [
    '/api/admin/overview',
    '/api/admin/users',
    '/api/admin/roles',
    '/api/admin/audit-logs?actionType=all&status=all&page=1&limit=20',
    '/api/admin/login-attempts?success=all&page=1&limit=20',
    '/api/admin/security',
    '/api/admin/system-settings',
  ]) {
    const unauthRes = await attacker.request(unauthAdminRoute);
    assert.equal(unauthRes.status, 401, `Unauthenticated caller must get 401 on ${unauthAdminRoute}`);
  }

  // 1. Regular users register cleanly and create private financial records
  await alpha.request('/api/auth/status');
  const regAlpha = await alpha.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Friend Alpha',
      username: 'alpha.user',
      email: 'alpha@example.com',
      password: 'AlphaPassword#1',
    }),
  });
  assert.equal(regAlpha.status, 201);
  assert.equal(regAlpha.body.user.role, 'user');
  assert.equal(regAlpha.body.user.username, 'alpha.user');
  assert.equal(regAlpha.body.user.isSuperAdmin, false);
  const alphaId = regAlpha.body.user.id;

  const alphaCats = await alpha.request('/api/categories?type=expense');
  const alphaFoodCat = alphaCats.body.data.find((c) => c.name === 'Food') || alphaCats.body.data[0];

  const alphaTx = await alpha.request('/api/transactions', {
    method: 'POST',
    body: JSON.stringify({
      type: 'expense',
      amountPaise: 245000,
      categoryId: alphaFoodCat.id,
      description: 'Private Alpha Dinner Secret Note',
      paymentMethod: 'UPI',
      transactionDate: today,
    }),
  });
  assert.equal(alphaTx.status, 201);

  const alphaBudgetRes = await alpha.request('/api/budgets', {
    method: 'POST',
    body: JSON.stringify({ categoryId: alphaFoodCat.id, month: monthKey, limitPaise: 600000 }),
  });
  assert.equal(alphaBudgetRes.status, 201);

  await bravo.request('/api/auth/status');
  const regBravo = await bravo.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Friend Bravo',
      email: 'bravo@example.com',
      password: 'BravoPassword#1',
    }),
  });
  assert.equal(regBravo.status, 201);
  assert.ok(regBravo.body.user.username.startsWith('bravo'));
  const bravoId = regBravo.body.user.id;

  // 2. Phase 7 strict user-to-user financial isolation & non-admin endpoint blocking
  const bravoTransactions = await bravo.request(`/api/transactions?userId=${alphaId}`);
  assert.equal(bravoTransactions.status, 200);
  assert.equal(bravoTransactions.body.data.items.length, 0);

  const bravoSummaryAttempt = await bravo.request(`/api/dashboard/summary?userId=${alphaId}`);
  assert.equal(bravoSummaryAttempt.status, 200);
  assert.equal(bravoSummaryAttempt.body.data.summary.totalExpensesPaise, 0);

  for (const adminEndpoint of [
    '/api/admin/overview',
    '/api/admin/users',
    '/api/admin/roles',
    '/api/admin/audit-logs',
    '/api/admin/system-settings',
  ]) {
    const blocked = await bravo.request(adminEndpoint);
    assert.equal(blocked.status, 403, `Standard user must get 403 on ${adminEndpoint}`);
  }

  // 3. Superadmin logs in via username ('superadmin')
  await superAdmin.request('/api/auth/status');
  const saLogin = await superAdmin.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: 'superadmin',
      password: TEST_SA_PASSWORD,
    }),
  });
  assert.equal(saLogin.status, 200);
  assert.equal(saLogin.body.user.role, 'superadmin');
  assert.equal(saLogin.body.user.isSuperAdmin, true);
  assert.ok(saLogin.body.user.permissions.includes('admin:roles:manage'));
  const superAdminId = saLogin.body.user.id;

  // 4. Phase 7 privacy: Superadmin user list & profile contain ZERO private financial records or passwords
  const overviewRes = await superAdmin.request('/api/admin/overview');
  assert.equal(overviewRes.status, 200);
  const ov = overviewRes.body.data;
  assert.ok(ov.stats.totalUsers >= 3);
  assert.equal(ov.users.total, ov.stats.totalUsers);
  assert.ok(ov.registrations.today >= 2);
  assert.ok(ov.registrations.thisWeek >= 2);
  assert.ok(ov.registrations.thisMonth >= 2);
  assert.equal(ov.registrations.last7Days.length, 7);
  assert.equal(ov.registrations.last30Days.length, 30);
  assert.equal(ov.systemHealth.backend, 'ACTIVE');
  assert.equal(ov.systemHealth.database, 'ACTIVE');
  assert.equal(ov.systemHealth.authentication, 'ACTIVE');
  assert.ok(Array.isArray(ov.recentActivity));
  assert.ok(Array.isArray(ov.recentlyActiveUsers));
  assert.equal(ov.activitySeries.length, 7);
  assert.ok(!JSON.stringify(ov).includes('Private Alpha Dinner Secret Note'));
  assert.ok(!JSON.stringify(ov).includes('passwordHash'));

  const usersListRes = await superAdmin.request(
    '/api/admin/users?search=alpha&role=user&status=active&sortBy=createdAt&sortDir=desc&page=1&limit=10'
  );
  assert.equal(usersListRes.status, 200);
  assert.equal(usersListRes.body.data.items.length, 1);
  assert.equal(usersListRes.body.data.items[0].username, 'alpha.user');
  const rawAdminPayload = JSON.stringify(usersListRes.body);
  assert.ok(!rawAdminPayload.includes('Private Alpha Dinner Secret Note'));
  assert.ok(!rawAdminPayload.includes('AlphaPassword#1'));
  assert.ok(!rawAdminPayload.includes('passwordHash'));

  const alphaProfileRes = await superAdmin.request(`/api/admin/users/${alphaId}`);
  assert.equal(alphaProfileRes.status, 200);
  assert.equal(alphaProfileRes.body.data.user.email, 'alpha@example.com');
  assert.ok(!JSON.stringify(alphaProfileRes.body).includes('Private Alpha Dinner Secret Note'));

  // 5. Superadmin creates a delegated ADMIN user and edits user profile
  const createAdminRes = await superAdmin.request('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Delegated Operator',
      username: 'ops.admin',
      email: 'ops.admin@example.com',
      password: 'OpsPassword#1',
      role: 'admin',
      status: 'active',
      mustChangePassword: false,
    }),
  });
  assert.equal(createAdminRes.status, 201);
  const opsAdminId = createAdminRes.body.data.id;

  const dupProfileRes = await superAdmin.request(`/api/admin/users/${alphaId}`, {
    method: 'PUT',
    body: JSON.stringify({
      username: 'ops.admin',
      name: 'Friend Alpha',
      email: 'alpha@example.com',
    }),
  });
  assert.equal(dupProfileRes.status, 409);

  const editProfileRes = await superAdmin.request(`/api/admin/users/${alphaId}`, {
    method: 'PUT',
    body: JSON.stringify({
      username: 'alpha.renamed',
      name: 'Friend Alpha Updated',
      email: 'alpha@example.com',
    }),
  });
  assert.equal(editProfileRes.status, 200);
  assert.equal(editProfileRes.body.data.username, 'alpha.renamed');

  // 6. Phase 6 RBAC: Delegated ADMIN starts with zero admin permissions; Superadmin grants selective subset
  await delegatedAdmin.request('/api/auth/status');
  const opsLoginRes = await delegatedAdmin.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'ops.admin', password: 'OpsPassword#1' }),
  });
  assert.equal(opsLoginRes.status, 200);
  assert.equal(opsLoginRes.body.user.role, 'admin');

  // Initially seeded ADMIN defaults allow read overview/users/audit, but deny write/create/update/status/password
  assert.equal((await delegatedAdmin.request('/api/admin/users')).status, 200);
  assert.equal(
    (
      await delegatedAdmin.request('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Blocked Provision',
          email: 'blocked.provision@example.com',
          password: 'Password#123',
        }),
      })
    ).status,
    403
  );

  // Attempting to assign Superadmin-only permission key in roles update must fail validation
  const illegalGrant = await superAdmin.request('/api/admin/roles/admin/permissions', {
    method: 'PUT',
    body: JSON.stringify({
      permissions: { 'admin:roles:manage': true },
    }),
  });
  assert.equal(illegalGrant.status, 400);

  // Dynamically revoke admin:users:read -> immediately enforced on backend (403)
  const revokeReadRes = await superAdmin.request('/api/admin/roles/admin/permissions', {
    method: 'PUT',
    body: JSON.stringify({
      permissions: {
        'admin:users:read': false,
        'admin:audit:read': true,
      },
    }),
  });
  assert.equal(revokeReadRes.status, 200);
  assert.equal((await delegatedAdmin.request('/api/admin/users')).status, 403);

  const validGrant = await superAdmin.request('/api/admin/roles/admin/permissions', {
    method: 'PUT',
    body: JSON.stringify({
      permissions: {
        'admin:users:read': true,
        'admin:audit:read': true,
      },
    }),
  });
  assert.equal(validGrant.status, 200);

  // Granted endpoints succeed; Superadmin-only endpoints (including Overview) remain strictly denied (403)
  assert.equal((await delegatedAdmin.request('/api/admin/overview')).status, 403);
  assert.equal((await delegatedAdmin.request('/api/admin/users')).status, 200);
  assert.equal((await delegatedAdmin.request('/api/admin/audit-logs')).status, 200);
  assert.equal((await delegatedAdmin.request('/api/admin/roles')).status, 403);
  assert.equal((await delegatedAdmin.request('/api/admin/system-settings')).status, 403);
  assert.equal((await delegatedAdmin.request('/api/backup')).status, 403);
  assert.equal(
    (
      await delegatedAdmin.request(`/api/admin/users/${alphaId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: 'superadmin' }),
      })
    ).status,
    403
  );

  // 7. Superadmin self-protection & last-superadmin safeguards
  assert.equal(
    (
      await superAdmin.request(`/api/admin/users/${superAdminId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: 'user' }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await superAdmin.request(`/api/admin/users/${superAdminId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'suspended' }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await superAdmin.request(`/api/admin/users/${superAdminId}/revoke-sessions`, {
        method: 'POST',
      })
    ).status,
    400
  );

  // 8. Temporary password reset, session revocation & forced password change on next login
  const tempResetRes = await superAdmin.request(`/api/admin/users/${bravoId}/password`, {
    method: 'POST',
    body: JSON.stringify({ mode: 'temporary' }),
  });
  assert.equal(tempResetRes.status, 200);
  const temporaryPassword = tempResetRes.body.data.temporaryPassword;
  assert.ok(temporaryPassword && temporaryPassword.length >= 10);

  // Bravo's previous session was revoked immediately
  assert.equal((await bravo.request('/api/transactions')).status, 401);

  // Refresh session/CSRF token (just as client api.js does automatically) and sign in with temp password
  await bravo.request('/api/auth/status');
  const bravoTempLogin = await bravo.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: 'bravo@example.com',
      password: temporaryPassword,
    }),
  });
  assert.equal(bravoTempLogin.status, 200);
  assert.equal(bravoTempLogin.body.user.mustChangePassword, true);

  const blockedUntilChanged = await bravo.request('/api/transactions');
  assert.equal(blockedUntilChanged.status, 403);
  assert.equal(blockedUntilChanged.body.error.code, 'PASSWORD_CHANGE_REQUIRED');

  const forcedChangeRes = await bravo.request('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      email: 'bravo@example.com',
      currentPassword: temporaryPassword,
      newPassword: 'BravoNewPassword#2',
    }),
  });
  assert.equal(forcedChangeRes.status, 200);
  assert.equal(forcedChangeRes.body.user.mustChangePassword, false);
  assert.equal((await bravo.request('/api/transactions')).status, 200);

  // 9. Account suspension, blocked login telemetry & restoration
  const suspendAlpha = await superAdmin.request(`/api/admin/users/${alphaId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'suspended' }),
  });
  assert.equal(suspendAlpha.status, 200);
  assert.equal(suspendAlpha.body.data.status, 'suspended');

  // Alpha's active session was immediately revoked
  assert.equal((await alpha.request('/api/transactions')).status, 401);

  // Suspended account login attempt is denied and logged
  await attacker.request('/api/auth/status');
  const suspendedLoginAttempt = await attacker.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: 'alpha.renamed',
      password: 'AlphaPassword#1',
    }),
  });
  assert.equal(suspendedLoginAttempt.status, 403);
  assert.equal(suspendedLoginAttempt.body.error.code, 'ACCOUNT_SUSPENDED');

  // Wrong password login failure is also logged
  const wrongPassAttempt = await attacker.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: 'bravo@example.com',
      password: 'DefinitelyWrongPassword',
    }),
  });
  assert.equal(wrongPassAttempt.status, 401);

  // Restore Alpha and deactivate Ops Admin
  const restoreAlpha = await superAdmin.request(`/api/admin/users/${alphaId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'active' }),
  });
  assert.equal(restoreAlpha.status, 200);
  assert.equal(restoreAlpha.body.data.status, 'active');

  const revokeOps = await superAdmin.request(`/api/admin/users/${opsAdminId}/revoke-sessions`, {
    method: 'POST',
  });
  assert.equal(revokeOps.status, 200);
  assert.equal((await delegatedAdmin.request('/api/admin/users')).status, 401);

  // 10. Audit Logs, Login Monitoring & Security Center contain complete, non-credential telemetry
  const auditLogsRes = await superAdmin.request('/api/admin/audit-logs?actionType=all&status=all&page=1&limit=50');
  assert.equal(auditLogsRes.status, 200);
  assert.ok(auditLogsRes.body.data.items.every((item) => typeof item.description === 'string' && item.description.length > 0));
  const actionsSeen = new Set(auditLogsRes.body.data.items.map((item) => item.actionType));
  for (const expectedAction of [
    'USER_REGISTERED',
    'LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'USER_CREATED_BY_ADMIN',
    'USER_PROFILE_UPDATED',
    'ADMIN_PASSWORD_RESET',
    'PASSWORD_CHANGED',
    'ACCOUNT_SUSPENDED',
    'ACCOUNT_RESTORED',
    'SESSIONS_REVOKED',
    'PERMISSION_DENIED',
    'SUPERADMIN_ACCESS_DENIED',
  ]) {
    assert.ok(actionsSeen.has(expectedAction), `Expected audit action ${expectedAction}`);
  }
  const serializedLogs = JSON.stringify(auditLogsRes.body);
  assert.ok(!serializedLogs.includes(temporaryPassword));
  assert.ok(!serializedLogs.includes('BravoNewPassword#2'));
  assert.ok(!serializedLogs.includes('DefinitelyWrongPassword'));

  assert.equal((await superAdmin.request('/api/admin/audit-logs?page=abc')).status, 400);
  const outOfRangePage = await superAdmin.request('/api/admin/audit-logs?actionType=all&status=all&page=999&limit=20');
  assert.equal(outOfRangePage.status, 200);
  assert.equal(outOfRangePage.body.data.items.length, 0);

  const loginMonitorRes = await superAdmin.request('/api/admin/login-attempts?success=false&username=bravo&page=1&limit=20');
  assert.equal(loginMonitorRes.status, 200);
  assert.ok(loginMonitorRes.body.data.items.length >= 1);
  assert.ok(loginMonitorRes.body.data.items[0].username);
  assert.ok(loginMonitorRes.body.data.items[0].timestamp);

  const securityRes = await superAdmin.request('/api/admin/security');
  assert.equal(securityRes.status, 200);
  assert.ok(Array.isArray(securityRes.body.data.controls));
  assert.ok(securityRes.body.data.controls.some((c) => c.id === 'csrf' && c.status === 'ACTIVE'));
  assert.ok(securityRes.body.data.controls.some((c) => c.id === 'accountLockout' && c.status === 'NOT_CONFIGURED'));
  assert.ok(Array.isArray(securityRes.body.data.recentSecurityEvents));

  const rolesRes = await superAdmin.request('/api/admin/roles');
  assert.equal(rolesRes.status, 200);
  assert.equal(rolesRes.body.data.roles.length, 3);

  // 11. System Settings, Per-Key Endpoints, Registration Lockdown & Maintenance Mode
  const sysRes = await superAdmin.request('/api/admin/system-settings');
  assert.equal(sysRes.status, 200);
  assert.equal(sysRes.body.data.health.database, 'connected');
  assert.equal(sysRes.body.data.health.databaseType, 'SQLite (better-sqlite3)');
  assert.equal(sysRes.body.data.application.configuredPorts.frontend, 5173);
  assert.ok(sysRes.body.data.aiConfig.status);
  assert.ok(!JSON.stringify(sysRes.body).includes(env.SESSION_SECRET));

  assert.equal((await superAdmin.request('/api/admin/system-settings/SESSION_SECRET')).status, 400);
  const singleKeyGet = await superAdmin.request('/api/admin/system-settings/allowRegistration');
  assert.equal(singleKeyGet.status, 200);
  assert.equal(singleKeyGet.body.data.value, true);

  const singleKeyPut = await superAdmin.request('/api/admin/system-settings/allowRegistration', {
    method: 'PUT',
    body: JSON.stringify({ value: false }),
  });
  assert.equal(singleKeyPut.status, 200);
  assert.equal(singleKeyPut.body.data.value, false);

  const lockRegRes = await superAdmin.request('/api/admin/system-settings', {
    method: 'PUT',
    body: JSON.stringify({
      allowRegistration: false,
      maintenanceMode: true,
      maintenanceMessage: 'Scheduled Superadmin security upgrade.',
      sessionMaxAgeHours: 72,
    }),
  });
  assert.equal(lockRegRes.status, 200);

  // Standard user blocked by Maintenance Mode (503) while Superadmin keeps working
  const userDuringMaintenance = await bravo.request('/api/transactions');
  assert.equal(userDuringMaintenance.status, 503);
  assert.equal(userDuringMaintenance.body.error.code, 'MAINTENANCE_MODE');
  assert.equal((await superAdmin.request('/api/admin/overview')).status, 200);

  // Turn off maintenance mode and re-test registration disabled
  await superAdmin.request('/api/admin/system-settings', {
    method: 'PUT',
    body: JSON.stringify({
      allowRegistration: false,
      maintenanceMode: false,
    }),
  });
  const blockedSignup = await attacker.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Blocked Signup',
      email: 'blocked@example.com',
      password: 'Password#123',
    }),
  });
  assert.equal(blockedSignup.status, 403);
  assert.equal(blockedSignup.body.error.code, 'REGISTRATION_DISABLED');
});

test('Overview analytics handles empty login/reset tables safely with integer zero counts', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-overview-empty-'));
  initDatabase(path.join(tmpDir, 'empty.db'), { superadminPassword: TEST_SA_PASSWORD });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const sa = createSessionClient(baseUrl);
  await sa.request('/api/auth/status');
  const login = await sa.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: env.SUPERADMIN_EMAIL,
      identifier: 'superadmin',
      password: TEST_SA_PASSWORD,
    }),
  });
  assert.equal(login.status, 200);

  const res = await sa.request('/api/admin/overview');
  assert.equal(res.status, 200);
  const data = res.body.data;
  assert.equal(data.users.total, 1);
  assert.equal(data.users.suspended, 0);
  assert.equal(data.users.deactivated, 0);
  assert.equal(data.logins.failed, 0);
  assert.equal(data.passwordResets.total, 0);
  assert.equal(data.passwordResets.today, 0);
  assert.equal(data.registrations.last7Days.length, 7);
  assert.equal(data.registrations.last30Days.length, 30);
  assert.equal(data.systemHealth.backend, 'ACTIVE');
  assert.equal(data.systemHealth.database, 'ACTIVE');
});

test('Group H security: no hardcoded default Superadmin password, existing hash preserved, and strong initial credentials enforced cleanly', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-h-'));
  const isolatedDb = path.join(tmpDir, 'isolated.db');
  const prevSaPw = process.env.SUPERADMIN_PASSWORD;

  t.after(() => {
    if (prevSaPw === undefined) {
      delete process.env.SUPERADMIN_PASSWORD;
    } else {
      process.env.SUPERADMIN_PASSWORD = prevSaPw;
    }
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Fresh DB without SUPERADMIN_PASSWORD fails safely without leaking password values
  delete process.env.SUPERADMIN_PASSWORD;
  assert.throws(
    () => initDatabase(isolatedDb),
    (err) => err.message.includes('SUPERADMIN_PASSWORD') && !err.message.includes(TEST_SA_PASSWORD)
  );

  // 2. Weak & legacy default passwords are rejected without leaking password string in error messages
  for (const weak of ['superadmin@123', 'change-me-superadmin-password', 'short1!', 'lowercaseonly12!']) {
    assert.throws(
      () => initDatabase(isolatedDb, { superadminPassword: weak }),
      (err) => !err.message.includes(weak)
    );
  }

  // 3. Strong password seeds fresh DB cleanly, and reopening WITHOUT SUPERADMIN_PASSWORD or WITH another password preserves existing hash byte-for-byte
  initDatabase(isolatedDb, { superadminPassword: TEST_SA_PASSWORD });
  const initialRow = getDatabase()
    .prepare("SELECT id, email, role, password_hash FROM users WHERE lower(role) = 'superadmin'")
    .get();
  assert.ok(initialRow);
  assert.ok(initialRow.password_hash.startsWith('$2'));
  closeDatabase();

  // Reopen with empty SUPERADMIN_PASSWORD -> must succeed and preserve original account & hash
  initDatabase(isolatedDb, { superadminPassword: '' });
  const afterEmptyRow = getDatabase()
    .prepare('SELECT id, email, role, password_hash FROM users WHERE id = ?')
    .get(initialRow.id);
  assert.deepEqual(afterEmptyRow, initialRow);
  closeDatabase();

  // Reopen with DIFFERENT SUPERADMIN_PASSWORD -> must still preserve existing hash untouched!
  initDatabase(isolatedDb, { superadminPassword: 'Different#StrongPassword99!' });
  const afterDiffRow = getDatabase()
    .prepare('SELECT id, email, role, password_hash FROM users WHERE id = ?')
    .get(initialRow.id);
  assert.deepEqual(afterDiffRow, initialRow);
  closeDatabase();

  // 4. Child process startup in production with missing or weak SUPERADMIN_PASSWORD rejects cleanly
  const testSecret = 'test_only_random_secret_value_at_least_32_chars_long_12345';
  const weakEnvChild = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', "import './src/config/env.js';"],
    {
      cwd: 'd:/expenser/server',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SESSION_SECRET: testSecret,
        CLIENT_ORIGIN: 'https://finance.example.pages.dev',
        SUPERADMIN_PASSWORD: 'superadmin@123',
      },
      encoding: 'utf8',
    }
  );
  assert.notEqual(weakEnvChild.status, 0);
  assert.ok(!weakEnvChild.stderr.includes('superadmin@123'));
  assert.ok(!weakEnvChild.stdout.includes('superadmin@123'));
});
