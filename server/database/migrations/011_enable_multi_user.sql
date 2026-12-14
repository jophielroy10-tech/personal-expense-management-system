CREATE TABLE IF NOT EXISTS users_multi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) >= 2),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO users_multi (id, name, email, password_hash, currency, created_at, updated_at)
SELECT id, name, email, password_hash, currency, created_at, updated_at
FROM users;

DROP TABLE users;

ALTER TABLE users_multi RENAME TO users;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
