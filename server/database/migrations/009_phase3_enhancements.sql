ALTER TABLE savings_goals
  ADD COLUMN description TEXT NOT NULL DEFAULT '';

ALTER TABLE app_settings
  ADD COLUMN budget_warning_pct INTEGER NOT NULL DEFAULT 75
  CHECK (budget_warning_pct BETWEEN 1 AND 99);

ALTER TABLE app_settings
  ADD COLUMN budget_critical_pct INTEGER NOT NULL DEFAULT 90
  CHECK (budget_critical_pct BETWEEN 1 AND 100);

ALTER TABLE monthly_budgets
  ADD COLUMN warning_threshold_pct INTEGER
  CHECK (warning_threshold_pct IS NULL OR (warning_threshold_pct BETWEEN 1 AND 99));

ALTER TABLE monthly_budgets
  ADD COLUMN critical_threshold_pct INTEGER
  CHECK (critical_threshold_pct IS NULL OR (critical_threshold_pct BETWEEN 1 AND 100));
