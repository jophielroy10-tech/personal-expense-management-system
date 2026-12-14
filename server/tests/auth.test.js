import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import app from '../src/app.js';
import { closeDatabase, getDatabase, initDatabase } from '../src/config/database.js';

function createTestClient(baseUrl) {
  let cookieHeader = '';
  let csrfToken = '';

  async function request(endpoint, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      headers,
    });

    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    }

    const body = await res.json().catch(() => null);
    if (body?.csrfToken) {
      csrfToken = body.csrfToken;
    }

    return { status: res.status, headers: res.headers, body };
  }

  return {
    request,
    getSetCookieFlags: () => cookieHeader,
    clearCookies: () => {
      cookieHeader = '';
      csrfToken = '';
    },
  };
}

test('Authentication: initial setup, single-user lock, CSRF, session cookies, login, and logout', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-auth-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  initDatabase(dbPath, { superadminPassword: 'TestOnly#SuperAdmin!2026' });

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
  const client = createTestClient(baseUrl);

  // 1. Before setup, status reports setupRequired=true and /me returns 401
  const statusBefore = await client.request('/api/auth/status');
  assert.equal(statusBefore.status, 200);
  assert.equal(statusBefore.body.setupRequired, true);
  assert.equal(statusBefore.body.authenticated, false);
  assert.ok(statusBefore.body.csrfToken);

  const meUnauth = await client.request('/api/auth/me');
  assert.equal(meUnauth.status, 401);

  // 2. Private endpoints reject unauthenticated access
  for (const route of [
    '/api/transactions',
    '/api/analytics/monthly',
    '/api/budgets',
    '/api/goals',
    '/api/suggestions',
    '/api/reports/excel',
    '/api/reports/pdf',
    '/api/backup',
  ]) {
    const unauthRes = await client.request(route);
    assert.equal(unauthRes.status, 401, `Expected 401 on ${route}`);
  }

  // 3. Invalid setup payload rejected with 400
  const invalidSetup = await client.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ name: 'A', email: 'not-an-email', password: '123' }),
  });
  assert.equal(invalidSetup.status, 400);

  // 4. Missing CSRF token rejected with 403
  const noCsrfRes = await fetch(`${baseUrl}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Aarav', email: 'aarav@local.test', password: 'Password123!' }),
  });
  assert.equal(noCsrfRes.status, 403);

  // 5. Valid initial setup succeeds and sets HttpOnly SameSite=Lax cookie + seeds 14 categories
  const setupRes = await client.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Aarav Sharma',
      email: 'aarav@local.test',
      password: 'Password123!',
    }),
  });
  assert.equal(setupRes.status, 201);
  assert.equal(setupRes.body.user.email, 'aarav@local.test');
  assert.equal(setupRes.body.user.currency, 'INR');
  assert.equal(setupRes.body.user.passwordHash, undefined);
  const rawSetCookie = setupRes.headers.getSetCookie().join('; ');
  assert.match(rawSetCookie, /HttpOnly/i);
  assert.match(rawSetCookie, /SameSite=Lax/i);

  // 6. Second setup attempt is blocked (single user only)
  const secondSetup = await client.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Intruder',
      email: 'other@local.test',
      password: 'Password123!',
    }),
  });
  assert.equal(secondSetup.status, 403);

  // 7. Session verification succeeds on /api/auth/me and categories are seeded
  const meAuthed = await client.request('/api/auth/me');
  assert.equal(meAuthed.status, 200);
  assert.equal(meAuthed.body.authenticated, true);
  assert.equal(meAuthed.body.user.name, 'Aarav Sharma');

  const categoriesRes = await client.request('/api/categories');
  assert.equal(categoriesRes.status, 200);
  assert.equal(categoriesRes.body.data.length, 14);

  // 8. Logout destroys session
  const logoutRes = await client.request('/api/auth/logout', { method: 'POST' });
  assert.equal(logoutRes.status, 200);

  const meAfterLogout = await client.request('/api/auth/me');
  assert.equal(meAfterLogout.status, 401);

  // 9. Refresh CSRF via /status and test validation + wrong password + valid login (email, identifier & username)
  await client.request('/api/auth/status');

  const emptyEmailLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: '   ', password: 'Password123!' }),
  });
  assert.equal(emptyEmailLogin.status, 400);

  const emptyPassLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'aarav@local.test', password: '' }),
  });
  assert.equal(emptyPassLogin.status, 400);

  const invalidEmailLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'invalid-email@', password: 'Password123!' }),
  });
  assert.equal(invalidEmailLogin.status, 400);

  const badLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'aarav@local.test', password: 'WrongPassword!' }),
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: '  AARAV@LOCAL.TEST ',
      identifier: '  AARAV@LOCAL.TEST ',
      password: 'Password123!',
    }),
  });
  assert.equal(goodLogin.status, 200);
  assert.equal(goodLogin.body.user.email, 'aarav@local.test');

  // Session persists across refresh (/auth/me)
  const mePersisted = await client.request('/api/auth/me');
  assert.equal(mePersisted.status, 200);
  assert.equal(mePersisted.body.user.email, 'aarav@local.test');

  await client.request('/api/auth/logout', { method: 'POST' });
  await client.request('/api/auth/status');

  // Username login works cleanly as well
  const usernameLogin = await client.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: setupRes.body.user.username,
      identifier: setupRes.body.user.username,
      password: 'Password123!',
    }),
  });
  assert.equal(usernameLogin.status, 200);
  assert.equal(usernameLogin.body.user.email, 'aarav@local.test');
});

test('Group G security: production proxy trust, cookie flags, session rotation on login, and expired session rejection', async (t) => {
  const testSecret = 'test_only_random_secret_value_at_least_32_chars_long_12345';

  // 1. Validate env defaults and guards in production vs invalid configs
  const validProd = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', "import { env } from './src/config/env.js'; console.log(JSON.stringify({ tp: env.TRUST_PROXY, cs: env.COOKIE_SECURE, ss: env.COOKIE_SAMESITE }));"],
    {
      cwd: 'd:/expenser/server',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SESSION_SECRET: testSecret,
        CLIENT_ORIGIN: 'https://finance.example.pages.dev',
        SUPERADMIN_PASSWORD: 'TestOnly#StrongPass99',
        TRUST_PROXY: '',
        COOKIE_SECURE: '',
        COOKIE_SAMESITE: '',
      },
      encoding: 'utf8',
    }
  );
  assert.equal(validProd.status, 0, validProd.stderr);
  const parsed = JSON.parse(validProd.stdout.trim());
  assert.equal(parsed.tp, 1);
  assert.equal(parsed.cs, true);
  assert.equal(parsed.ss, 'lax');

  for (const badVars of [
    { TRUST_PROXY: 'true' },
    { TRUST_PROXY: 'invalid_keyword' },
    { TRUST_PROXY: '99' },
    { COOKIE_SAMESITE: 'invalid' },
    { COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' },
  ]) {
    const badRes = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', "import './src/config/env.js';"],
      {
        cwd: 'd:/expenser/server',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          SESSION_SECRET: testSecret,
          CLIENT_ORIGIN: 'https://finance.example.pages.dev',
          SUPERADMIN_PASSWORD: 'TestOnly#StrongPass99',
          ...badVars,
        },
        encoding: 'utf8',
      }
    );
    assert.notEqual(badRes.status, 0, `Expected failure for ${JSON.stringify(badVars)}`);
  }

  // 2. Verify session ID rotation on login and strict rejection of expired SQLite session rows
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-group-g-'));
  initDatabase(path.join(tmpDir, 'sess.db'), { superadminPassword: 'TestOnly#SuperAdmin!2026' });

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
  const client = createTestClient(baseUrl);

  await client.request('/api/auth/status');
  const anonCookie = client.getSetCookieFlags();

  const regRes = await client.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Sess User', email: 'sess@local.test', password: 'Password123!' }),
  });
  assert.equal(regRes.status, 201);
  const regCookie = client.getSetCookieFlags();
  assert.notEqual(regCookie, anonCookie);

  // Expire every row in sessions table and verify backend denies access cleanly
  getDatabase().prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 60_000);
  const expiredMe = await client.request('/api/auth/me');
  assert.equal(expiredMe.status, 401);
});
