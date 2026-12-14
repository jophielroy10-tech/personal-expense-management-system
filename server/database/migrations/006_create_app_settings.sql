CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'system')),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  monthly_budget_limit_paise INTEGER NOT NULL DEFAULT 0 CHECK (monthly_budget_limit_paise >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
