CREATE TABLE IF NOT EXISTS users_v4 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL CHECK (length(trim(name)) >= 2),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'superadmin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deactivated')),
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO users_v4 (
  id,
  username,
  name,
  email,
  password_hash,
  currency,
  role,
  status,
  must_change_password,
  last_login_at,
  created_at,
  updated_at
)
SELECT
  id,
  CASE
    WHEN lower(email) = 'superadmin@gmail.com' THEN 'superadmin'
    ELSE lower(
      CASE
        WHEN instr(email, '@') > 1 THEN substr(email, 1, instr(email, '@') - 1) || '_' || id
        ELSE 'user_' || id
      END
    )
  END,
  name,
  email,
  password_hash,
  currency,
  CASE WHEN role IN ('user', 'admin', 'superadmin') THEN role ELSE 'user' END,
  'active',
  0,
  NULL,
  created_at,
  updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_v4 RENAME TO users;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);

CREATE TABLE IF NOT EXISTS role_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('user', 'admin', 'superadmin')),
  permission TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (role, permission)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failure', 'denied')),
  ip_address TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action_type, created_at DESC);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  identifier TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_created ON login_attempts(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_user ON login_attempts(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS password_reset_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiated_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  method TEXT NOT NULL CHECK (
    method IN ('admin_direct', 'admin_temp_password', 'admin_reset_code', 'self_change', 'forgot_request', 'reset_code_redeem')
  ),
  force_change_next_login INTEGER NOT NULL DEFAULT 0 CHECK (force_change_next_login IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('requested', 'completed', 'failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_password_reset_events_user ON password_reset_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  allow_registration INTEGER NOT NULL DEFAULT 1 CHECK (allow_registration IN (0, 1)),
  maintenance_mode INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_mode IN (0, 1)),
  maintenance_message TEXT NOT NULL DEFAULT 'System maintenance is in progress. Only Superadmin can access the system right now.',
  session_max_age_hours INTEGER NOT NULL DEFAULT 168 CHECK (session_max_age_hours BETWEEN 1 AND 720),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO system_settings (id, allow_registration, maintenance_mode, session_max_age_hours)
VALUES (1, 1, 0, 168);

INSERT OR IGNORE INTO role_permissions (role, permission, enabled) VALUES
  ('superadmin', 'admin:overview:read', 1),
  ('superadmin', 'admin:users:read', 1),
  ('superadmin', 'admin:users:create', 1),
  ('superadmin', 'admin:users:update', 1),
  ('superadmin', 'admin:users:status', 1),
  ('superadmin', 'admin:users:password', 1),
  ('superadmin', 'admin:sessions:revoke', 1),
  ('superadmin', 'admin:audit:read', 1),
  ('superadmin', 'admin:roles:manage', 1),
  ('superadmin', 'admin:system:manage', 1),
  ('superadmin', 'admin:backup:manage', 1),
  ('admin', 'admin:overview:read', 1),
  ('admin', 'admin:users:read', 1),
  ('admin', 'admin:audit:read', 1),
  ('admin', 'admin:users:create', 0),
  ('admin', 'admin:users:update', 0),
  ('admin', 'admin:users:status', 0),
  ('admin', 'admin:users:password', 0),
  ('admin', 'admin:sessions:revoke', 0),
  ('user', 'own:finance:read', 1),
  ('user', 'own:finance:write', 1);
