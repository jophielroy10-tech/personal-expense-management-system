CREATE TABLE IF NOT EXISTS monthly_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  month TEXT NOT NULL CHECK (
    length(month) = 7
    AND month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
  ),
  limit_paise INTEGER NOT NULL CHECK (limit_paise >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, category_id, month)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_budgets_overall_unique
  ON monthly_budgets(user_id, month)
  WHERE category_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_monthly_budgets_user_month
  ON monthly_budgets(user_id, month);
