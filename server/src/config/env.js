import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(serverRoot, '.env') });

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
const isProduction = nodeEnv === 'production';

const ALLOWED_BIND_HOSTS = new Set(['127.0.0.1', 'localhost', '0.0.0.0']);
const configuredHost =
  process.env.HOST?.trim() || (isProduction ? '0.0.0.0' : '127.0.0.1');

if (!ALLOWED_BIND_HOSTS.has(configuredHost)) {
  throw new Error(
    `Invalid HOST "${configuredHost}". Allowed bind hosts are 127.0.0.1, localhost, or 0.0.0.0.`
  );
}

const rawPort = process.env.PORT?.trim();
let parsedPort = 3000;
if (rawPort !== undefined && rawPort !== '') {
  const numericPort = Number(rawPort);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    throw new Error(
      `Invalid PORT "${rawPort}". PORT must be an integer between 1 and 65535.`
    );
  }
  parsedPort = numericPort;
}

const sessionSecret = process.env.SESSION_SECRET?.trim();
if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must be set in environment and be at least 32 characters long.');
}
if (
  isProduction &&
  (sessionSecret.includes('replace-with-strong-random') ||
    sessionSecret.includes('change-me') ||
    /^(.)\1+$/.test(sessionSecret))
) {
  throw new Error(
    'Invalid SESSION_SECRET for production: replace placeholder values with a unique cryptographic random secret.'
  );
}

function parseOriginUrl(rawOrigin, label = 'origin') {
  const value = String(rawOrigin || '').trim();
  if (!value || value === '*') {
    throw new Error(`Invalid ${label}: wildcard "*" or empty origins are not permitted.`);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid ${label} "${value}". Must be a valid http:// or https:// URL.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Invalid ${label} "${value}". Only http:// and https:// origins are allowed.`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`Invalid ${label} "${value}". Origin must not include credentials, query, or hash.`);
  }
  return parsed.origin;
}

const rawClientOrigin = process.env.CLIENT_ORIGIN?.trim() || (isProduction ? '' : 'http://127.0.0.1:5173');
const clientOrigin = rawClientOrigin ? parseOriginUrl(rawClientOrigin, 'CLIENT_ORIGIN') : '';
if (isProduction && !clientOrigin) {
  throw new Error('CLIENT_ORIGIN must be explicitly set to the frontend https:// URL in production.');
}

function isPathInsideDirectory(targetPath, parentDir) {
  const normalizedTarget = path.resolve(targetPath);
  const normalizedParent = path.resolve(parentDir);
  const rel = path.relative(normalizedParent, normalizedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

const hasLocalEnvFile = fs.existsSync(path.join(serverRoot, '.env'));
const isRenderRuntime =
  process.env.RENDER === 'true' || Boolean(process.env.RENDER_SERVICE_ID?.trim());
const explicitPersistentRequirement =
  process.env.REQUIRE_PERSISTENT_STORAGE?.trim()?.toLowerCase();
if (
  explicitPersistentRequirement !== undefined &&
  explicitPersistentRequirement !== '' &&
  !['true', 'false'].includes(explicitPersistentRequirement)
) {
  throw new Error(
    `Invalid REQUIRE_PERSISTENT_STORAGE "${explicitPersistentRequirement}". Use true or false.`
  );
}

const requirePersistentStorage =
  explicitPersistentRequirement === 'true' ||
  (isProduction &&
    explicitPersistentRequirement !== 'false' &&
    (isRenderRuntime || !hasLocalEnvFile));

function resolveStorageLocation({ envKey, defaultRelative, examplePersistentPath }) {
  const raw = process.env[envKey]?.trim();
  if (!raw) {
    if (requirePersistentStorage) {
      throw new Error(
        `Persistent storage error: ${envKey} must be explicitly configured in production (e.g. ${examplePersistentPath}); silent fallback to ephemeral directories is disabled.`
      );
    }
    return path.resolve(serverRoot, defaultRelative);
  }

  if (requirePersistentStorage && raw === ':memory:') {
    throw new Error(
      `Persistent storage error: ${envKey} cannot use ":memory:" in production.`
    );
  }

  const resolved = path.isAbsolute(raw) ? raw : path.resolve(serverRoot, raw);

  if (requirePersistentStorage) {
    if (!path.isAbsolute(raw)) {
      throw new Error(
        `Persistent storage error: ${envKey} must be an absolute path in production (e.g. ${examplePersistentPath}).`
      );
    }
    if (isPathInsideDirectory(resolved, serverRoot)) {
      throw new Error(
        `Persistent storage error: ${envKey} must point outside the ephemeral server workspace (e.g. ${examplePersistentPath}).`
      );
    }
  }

  return resolved;
}

const resolvedDbPath = resolveStorageLocation({
  envKey: 'DB_PATH',
  defaultRelative: './database/personal_finance.db',
  examplePersistentPath: '/var/data/personal_finance.db',
});

const resolvedBackupsDir = resolveStorageLocation({
  envKey: 'BACKUPS_DIR',
  defaultRelative: './storage/backups',
  examplePersistentPath: '/var/data/backups',
});

const resolvedReceiptsDir = resolveStorageLocation({
  envKey: 'RECEIPTS_DIR',
  defaultRelative: './storage/receipts',
  examplePersistentPath: '/var/data/receipts',
});

if (path.resolve(resolvedReceiptsDir) === path.resolve(resolvedBackupsDir)) {
  throw new Error(
    'Invalid storage configuration: RECEIPTS_DIR and BACKUPS_DIR must reference distinct directories.'
  );
}

const aiProviderRaw = (process.env.AI_PROVIDER?.trim() || 'auto').toLowerCase();
const aiProvider = ['auto', 'gemini', 'openai', 'fallback'].includes(aiProviderRaw)
  ? aiProviderRaw
  : 'auto';

const allowedOriginsRaw = Array.from(
  new Set(
    (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((entry) => parseOriginUrl(entry, 'ALLOWED_ORIGINS'))
  )
);

const quickTunnelRaw = process.env.ALLOW_CLOUDFLARE_QUICK_TUNNEL?.trim()?.toLowerCase();
const allowCloudflareQuickTunnel =
  quickTunnelRaw === undefined || quickTunnelRaw === ''
    ? !isProduction
    : quickTunnelRaw === 'true';

const ALLOWED_TRUST_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);
function parseTrustProxySetting(rawValue, productionMode) {
  const trimmed = rawValue?.trim();
  if (!trimmed) {
    return productionMode ? 1 : 'loopback';
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'false' || lower === '0') {
    return false;
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (Number.isInteger(hops) && hops >= 1 && hops <= 5) {
      return hops;
    }
    throw new Error(`Invalid TRUST_PROXY hop count "${trimmed}". Use an integer between 1 and 5.`);
  }
  const tokens = lower.split(',').map((t) => t.trim()).filter(Boolean);
  if (tokens.length > 0 && tokens.every((t) => ALLOWED_TRUST_KEYWORDS.has(t))) {
    return tokens.length === 1 ? tokens[0] : tokens;
  }
  throw new Error(
    `Invalid TRUST_PROXY "${trimmed}". Allowed values: false, 1..5, or loopback/linklocal/uniquelocal.`
  );
}

const trustProxy = parseTrustProxySetting(process.env.TRUST_PROXY, isProduction);

const cookieSecureRaw = process.env.COOKIE_SECURE?.trim()?.toLowerCase();
let cookieSecure = isProduction ? true : 'auto';
if (cookieSecureRaw !== undefined && cookieSecureRaw !== '') {
  if (cookieSecureRaw === 'true') {
    cookieSecure = true;
  } else if (cookieSecureRaw === 'false') {
    cookieSecure = false;
  } else if (cookieSecureRaw === 'auto') {
    cookieSecure = 'auto';
  } else {
    throw new Error(`Invalid COOKIE_SECURE "${cookieSecureRaw}". Use true, false, or auto.`);
  }
}

const cookieSameSiteRaw = (process.env.COOKIE_SAMESITE?.trim() || 'lax').toLowerCase();
if (!['lax', 'strict', 'none'].includes(cookieSameSiteRaw)) {
  throw new Error(`Invalid COOKIE_SAMESITE "${cookieSameSiteRaw}". Use lax, strict, or none.`);
}
if (cookieSameSiteRaw === 'none' && cookieSecure === false) {
  throw new Error('Invalid cookie configuration: COOKIE_SAMESITE=none requires COOKIE_SECURE=true or auto.');
}

const DISALLOWED_SUPERADMIN_PASSWORDS = new Set([
  'change-me-superadmin-password',
  'password',
  'password123',
  'password@123',
  'admin123',
  'admin@123',
  '12345678',
  '123456789012',
]);

/**
 * Validates initial Superadmin password strength without exposing sensitive values.
 */
export function validateSuperadminPasswordStrength(password) {
  const value = String(password || '').trim();
  if (!value) {
    throw new Error(
      'Initial Superadmin setup requires an explicit SUPERADMIN_PASSWORD in environment variables.'
    );
  }
  const lower = value.toLowerCase();
  if (
    DISALLOWED_SUPERADMIN_PASSWORDS.has(lower) ||
    lower.startsWith('superadmin@') ||
    lower.includes('change-me') ||
    lower.includes('replace-with')
  ) {
    throw new Error(
      'Invalid SUPERADMIN_PASSWORD: default or placeholder credentials are not permitted.'
    );
  }
  if (value.length < 12 || value.length > 128) {
    throw new Error('Invalid SUPERADMIN_PASSWORD: must be 12-128 characters long.');
  }
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/[0-9]/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
    throw new Error(
      'Invalid SUPERADMIN_PASSWORD: must include uppercase, lowercase, digit, and symbol characters.'
    );
  }
  return value;
}

const configuredSuperadminPassword = process.env.SUPERADMIN_PASSWORD?.trim() || '';
if (configuredSuperadminPassword) {
  validateSuperadminPasswordStrength(configuredSuperadminPassword);
}

export const env = {
  NODE_ENV: nodeEnv,
  HOST: configuredHost,
  PORT: parsedPort,
  CLIENT_ORIGIN: clientOrigin,
  ALLOWED_ORIGINS: allowedOriginsRaw,
  ALLOW_CLOUDFLARE_QUICK_TUNNEL: allowCloudflareQuickTunnel,
  TRUST_PROXY: trustProxy,
  COOKIE_SECURE: cookieSecure,
  COOKIE_SAMESITE: cookieSameSiteRaw,
  DB_PATH: resolvedDbPath,
  BACKUPS_DIR: resolvedBackupsDir,
  RECEIPTS_DIR: resolvedReceiptsDir,
  IS_PERSISTENT_STORAGE_ENFORCED: requirePersistentStorage,
  SERVER_ROOT: serverRoot,
  SESSION_SECRET: sessionSecret,
  SESSION_COOKIE_NAME: process.env.SESSION_COOKIE_NAME?.trim() || 'pfm.sid',
  BCRYPT_ROUNDS: Math.min(14, Math.max(10, Number(process.env.BCRYPT_ROUNDS) || 12)),
  LOGIN_RATE_LIMIT_MAX: Math.max(3, Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10),
  AI_PROVIDER: aiProvider,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || '',
  GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY?.trim() || '',
  OPENAI_BASE_URL: (process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  OPENAI_MODEL: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
  AI_TIMEOUT_MS: Math.min(30000, Math.max(2000, Number(process.env.AI_TIMEOUT_MS) || 12000)),
  AI_RATE_LIMIT_MAX: Math.max(5, Number(process.env.AI_RATE_LIMIT_MAX) || 30),
  SUPERADMIN_EMAIL: (process.env.SUPERADMIN_EMAIL?.trim() || 'superadmin@gmail.com').toLowerCase(),
  SUPERADMIN_PASSWORD: configuredSuperadminPassword,
};
