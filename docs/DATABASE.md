# Database Schema Documentation

- **Engine**: SQLite (`better-sqlite3`)
- **File Location**: Configurable via `DB_PATH` (development default: `server/database/personal_finance.db`; Render Persistent Disk production example: `/var/data/personal_finance.db`).
- **Backup Location**: Configurable via `BACKUPS_DIR` (development default: `server/storage/backups`; Render Persistent Disk production example: `/var/data/backups`).
- **Production Persistence & Single-Instance Requirement**: In cloud hosting (e.g. Render), attach a persistent disk mounted at `/var/data` (requires an eligible paid Render service plan) and run **strictly one backend instance** (`scaling: 1`), because multiple instances cannot safely share concurrent writes to a single SQLite WAL database file.
- **Pragmas**: `PRAGMA journal_mode = WAL;`, `PRAGMA foreign_keys = ON;`, `PRAGMA busy_timeout = 5000;`
- **Monetary Representation**: All currency fields are stored as safe integers in **paise** (`₹100 = 10000 paise`).
- **Date Format**: ISO-8601 (`YYYY-MM-DD` for dates, `YYYY-MM` for monthly budgets, UTC ISO timestamps for audit columns).

## Tables

### 1. `users` (`001_create_users.sql`)
Stores the single local user account (`singleton_lock = 1 UNIQUE CHECK`).
- `id` (INTEGER PK)
- `name` (TEXT, >= 2 chars)
- `email` (TEXT UNIQUE COLLATE NOCASE)
- `password_hash` (TEXT, bcrypt)
- `currency` (TEXT, `'INR'`)
- `singleton_lock` (INTEGER, `1` unique)
- `created_at`, `updated_at` (TEXT)

### 2. `categories` (`002_create_categories.sql`)
Income and expense categories (`UNIQUE (user_id, type, normalized_name)`).
- `id` (INTEGER PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `name`, `normalized_name` (TEXT)
- `type` (`'income' | 'expense'`)
- `color`, `icon` (TEXT)
- `is_default` (`0 | 1`)
- `created_at` (TEXT)

Default categories seeded on setup:
- **Income**: `Salary`, `Business`, `Freelancing`, `Allowance`, `Other income`
- **Expense**: `Food`, `Transportation`, `Shopping`, `Education`, `Bills`, `Healthcare`, `Entertainment`, `Rent`, `Other expenses`

### 3. `transactions` (`003_create_transactions.sql`)
Income and expense ledger entries.
- `id` (INTEGER PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `category_id` (FK -> `categories.id` ON DELETE RESTRICT)
- `type` (`'income' | 'expense'`)
- `amount_paise` (INTEGER > 0)
- `description` (TEXT)
- `payment_method` (`'Cash' | 'UPI' | 'Debit card' | 'Credit card' | 'Bank transfer' | 'Other'`)
- `transaction_date` (`YYYY-MM-DD`)
- `created_at`, `updated_at` (TEXT)
- Indexes: `(user_id, transaction_date DESC, id DESC)`, `(user_id, type, transaction_date DESC, id DESC)`, `(category_id)`

### 4. `monthly_budgets` (`004_create_budgets.sql`, `009_phase3_enhancements.sql`)
Monthly overall (`category_id IS NULL`) and category-wise spending limits.
- `id` (INTEGER PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `category_id` (nullable FK -> `categories.id` ON DELETE CASCADE)
- `month` (`YYYY-MM`)
- `limit_paise` (INTEGER >= 0)
- `warning_threshold_pct` (nullable INTEGER 1..99)
- `critical_threshold_pct` (nullable INTEGER 1..100)
- `created_at`, `updated_at` (TEXT)
- Unique constraints prevent duplicate category/month or overall/month budgets.

### 5. `savings_goals` (`005_create_savings_goals.sql`, `009_phase3_enhancements.sql`)
Dedicated savings targets.
- `id` (INTEGER PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `name` (TEXT, UNIQUE per user)
- `description` (TEXT)
- `target_amount_paise` (INTEGER > 0)
- `current_amount_paise` (INTEGER >= 0, kept synced from `goal_contributions`)
- `target_date` (nullable `YYYY-MM-DD`)
- `status` (`'active' | 'completed' | 'paused'`)
- `created_at`, `updated_at` (TEXT)

### 6. `goal_contributions` (`007_create_goal_contributions.sql`)
Allocations toward savings goals (isolated from `transactions` so savings allocations never double-count as income or expenses).
- `id` (INTEGER PK)
- `goal_id` (FK -> `savings_goals.id` ON DELETE CASCADE)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `amount_paise` (INTEGER > 0)
- `contribution_date` (`YYYY-MM-DD`)
- `note` (TEXT)
- `created_at` (TEXT)

### 7. `app_settings` (`006_create_app_settings.sql`, `009_phase3_enhancements.sql`)
User theme, currency, overall monthly budget fallback, and budget alert thresholds (`budget_warning_pct = 75`, `budget_critical_pct = 90`).

### 8. `sessions` (`008_create_sessions.sql`)
SQLite-backed `express-session` persistence (`sid`, `sess`, `expires_at`).

### 9. `ai_chat_sessions` & `ai_chat_messages` (`010_ai_financial_intelligence.sql`)
Stores multi-turn AI Financial Chat Assistant sessions and grounded message history (`role`, `content`, `supporting_data_json`, `provider_mode`) strictly scoped to `user_id`.

### 10. `ai_notifications` (`010_ai_financial_intelligence.sql`)
Stores deduplicated smart alerts (`dedupe_key`, `type`, `severity`, `title`, `message`, `is_read`, `is_dismissed`, `UNIQUE(user_id, dedupe_key)`).

### 11. Multi-User, Superadmin, Audit & Smart Scanner Tables (`011`–`015`)
Includes multi-user isolation (`011_enable_multi_user.sql`), Superadmin roles & password resets (`012_superadmin_and_password_reset.sql`), user activity audit logs (`013_user_activity_logs.sql`), RBAC/security governance (`014_advanced_superadmin_control_panel.sql`), and receipt scanner records (`015_smart_expense_scanner.sql`).

---

## Render Production Persistence & Single-Instance Architecture

> **Status:** Local preparation and automated validation are complete. **Cloud deployment has NOT been performed** — no Render Web Service, Persistent Disk, or paid plan has been created.

### 1. Required `/var/data` Persistent Disk Layout
```text
/var/data/
├── personal_finance.db
├── receipts/
└── backups/
```

Required production environment configuration (`render.yaml` sets non-secret values; dashboard secrets stay unset in Git):
```env
NODE_ENV=production
HOST=0.0.0.0
REQUIRE_PERSISTENT_STORAGE=true
DB_PATH=/var/data/personal_finance.db
RECEIPTS_DIR=/var/data/receipts
BACKUPS_DIR=/var/data/backups
```

Startup & Shutdown Guarantees:
- **No silent ephemeral fallback:** When `RENDER=true`, `REQUIRE_PERSISTENT_STORAGE=true`, or running in production without a local `.env` file, `env.js` rejects missing, relative, `:memory:`, workspace-internal, or colliding `DB_PATH`/`RECEIPTS_DIR`/`BACKUPS_DIR` values before startup.
- **Startup directory & permission enforcement:** `server.js` initializes SQLite (`initDatabase()`) and checks/creates `RECEIPTS_DIR` and `BACKUPS_DIR` (`R_OK | W_OK`) before calling `app.listen()`. Unwritable mounts fail startup cleanly with a non-secret error.
- **SQLite WAL & graceful shutdown:** Enables `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`, runs idempotent migrations (`schema_migrations`), uses native `better-sqlite3` online backup (`db.backup`) to capture active WAL state, and flushes/truncates WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) on `SIGINT`/`SIGTERM` shutdown.

### 2. Single-Instance Enforcement (Render)
SQLite WAL on a single Render Persistent Disk cannot safely be written by multiple concurrent containers.
- `render.yaml` explicitly declares `plan: starter`, `numInstances: 1`, omits `scaling:` (autoscaling disabled), and attaches `disk.mountPath: /var/data`.
- **Important:** Application environment variables alone cannot prevent Render from horizontally scaling containers. Always verify in the **Render Dashboard** that **Instances = 1**, **Autoscaling = Disabled**, and the **Persistent Disk** is mounted at `/var/data` (requires an eligible paid Render plan).

---

## Render Cloud Migration Checklist

1. **Verified online database backup created (captures active WAL safely):**
   - Snapshot file in `server/storage/backups/`: `pfm-backup-20261214-092743-verified.db`
   - Size: `274,432` bytes | `PRAGMA integrity_check`: `ok`
   - Snapshot SHA-256: `03d7401a118d16e9dfd081908c98fc51f394d30d7af162c563ae39ef541365eb`
   - *Never copy only raw `personal_finance.db` while the database is live in WAL mode (`-wal` held `1,339,032` bytes of active state at verification time); always copy the SQLite online backup snapshot.*
2. **Recorded local database file metrics:**
   - Main `personal_finance.db` size: `274,432` bytes | SHA-256: `d7a113fd319572d135eed2389325af27052845c35b7db4bb7391aca2e2970cf1`
   - Record counts verified: `users = 3` (`superadmin = 1`), `categories = 42`, `transactions = 4`, `monthly_budgets = 1`, `scanned_documents = 6`, `schema_migrations = 15`.
3. **Recorded receipt directory metrics:**
   - Total files (excluding `.gitkeep`): `94` files (`620,829` total bytes across per-user subdirectories).
4. **Recorded receipt integrity manifest:**
   - Manifest aggregate SHA-256 (`94` files sorted by relative path `{rel, bytes, sha256}`): `f4828c6ee8aed524eba108ebf7f879e48c7106d65e54a2d25f9f96e2dd609b0b`.
5. **Provision Render service & Persistent Disk first (Manual Dashboard Step):**
   - Attach `/var/data` Persistent Disk (`>= 1 GB`) on a paid Starter+ single instance (`numInstances: 1`, autoscaling disabled), configure secrets, then transfer `pfm-backup-20261214-092743-verified.db` -> `/var/data/personal_finance.db` and `server/storage/receipts/<userId>/*` -> `/var/data/receipts/<userId>/` over Render SSH/SFTP while the service is paused or before serving user traffic.
6. **Verify uploaded database integrity on Render Shell:**
   - Check `sha256sum /var/data/personal_finance.db` matches `03d7401a118d16e9dfd081908c98fc51f394d30d7af162c563ae39ef541365eb` and run `PRAGMA integrity_check;` (`ok`) and `PRAGMA foreign_key_check;` (`0` rows).
7. **Verify receipt file counts & hashes on Render Shell:**
   - Confirm `find /var/data/receipts -type f ! -name .gitkeep | wc -l` equals `94` and checksums match local files.
8. **Confirm application record preservation:**
   - Log in cleanly with existing accounts (and Superadmin), confirm existing `users`, `transactions`, `scanned_documents`, and receipt preview endpoints load accurately.
9. **Smoke-test write persistence across container restart:**
   - Create a temporary test expense + receipt upload, restart the Render service, and confirm both remain present.
10. **Verify live backup & isolated restore test:**
    - Run **Settings → Database Backup & Restore → Backup Database** (writes to `/var/data/backups/`) and download/validate the `.db` backup file in an isolated local environment rather than running destructive restores directly on live production data.
