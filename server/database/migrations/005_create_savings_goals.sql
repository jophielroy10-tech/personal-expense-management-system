CREATE TABLE IF NOT EXISTS savings_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) >= 1),
  target_amount_paise INTEGER NOT NULL CHECK (target_amount_paise > 0),
  current_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (current_amount_paise >= 0),
  target_date TEXT CHECK (
    target_date IS NULL
    OR (
      length(target_date) = 10
      AND target_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    )
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_savings_goals_user_status
  ON savings_goals(user_id, status);
