# Setup & Operations Guide

## 1. Prerequisites
- Node.js `>= 22` (verified on `v24.15.0`)
- npm

## 2. Dependency Installation
Run from the workspace root (`d:\expenser`):

```bash
npm run install:all
```

## 3. Environment Configuration
Copy or review `server/.env` from `server/.env.example`:
- `NODE_ENV`: `development` locally, `production` on Render.
- `HOST`: `127.0.0.1` locally (`0.0.0.0` default in production containers).
- `PORT`: `3000` locally (dynamically injected by Render in production).
- `CLIENT_ORIGIN`: `http://127.0.0.1:5173` locally (`https://<your-app>.pages.dev` in production).
- `ALLOWED_ORIGINS`: Optional comma-separated extra HTTPS frontend origins (no wildcards).
- `ALLOW_CLOUDFLARE_QUICK_TUNNEL`: Defaults `true` in development, `false` in production.
- `TRUST_PROXY`: `loopback` in development, `1` in production behind Render's proxy.
- `COOKIE_SECURE` / `COOKIE_SAMESITE`: `auto` / `lax` in development; `true` / `lax` in production with same-origin Pages Functions proxy.
- `DB_PATH`, `RECEIPTS_DIR`, `BACKUPS_DIR`: Local defaults `./database/personal_finance.db`, `./storage/receipts`, `./storage/backups`; Render Persistent Disk production paths `/var/data/personal_finance.db`, `/var/data/receipts`, `/var/data/backups`.
- `SESSION_SECRET`: Secret >= 32 characters.
- `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`: Strong initial credential (`>= 12` chars with upper/lower/digit/symbol) required ONLY on initial fresh database seed (existing DB accounts remain untouched).
- `GEMINI_API_KEY` / `OPENAI_API_KEY`: Optional backend-only AI Vision & advisor secrets.
- `BCRYPT_ROUNDS=12`, `LOGIN_RATE_LIMIT_MAX=10`.

For Cloudflare Pages:
- Frontend build variable (`VITE_API_BASE_URL`): leave unset or `/api` for the same-origin `/api/*` Pages Function proxy (`client/functions/api/[[path]].js`).
- Pages Function server-side variable (`BACKEND_URL`): set in Cloudflare Pages dashboard to `https://<your-backend>.onrender.com`.

For Render Cloud Persistence & Single Instance (`render.yaml`):
- Root Blueprint (`render.yaml`) defines `numInstances: 1` (autoscaling disabled), `plan: starter` (paid plan required by Render for Persistent Disks), and mounts Persistent Disk at `/var/data`.
- Production enforces `REQUIRE_PERSISTENT_STORAGE=true`, `DB_PATH=/var/data/personal_finance.db`, `RECEIPTS_DIR=/var/data/receipts`, and `BACKUPS_DIR=/var/data/backups` cleanly at startup (never silently falling back to ephemeral directories).
- **Cloud deployment has NOT been performed.** Complete the Render Dashboard steps (paid plan, Persistent Disk `/var/data`, Instances = 1, Secrets) and see the [Render Cloud Migration Checklist](DATABASE.md#render-cloud-migration-checklist) before going live.

## 4. Database Initialization
- Migrations in `server/database/migrations/` (`001`–`015`) run automatically at server boot and track applied filenames in `schema_migrations`.
- On first fresh database boot, provide strong `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` in environment config before starting the server; friends/users can sign up at `/register` or `/setup`.

## 5. Development Mode
```bash
npm run dev
```
- Frontend: `http://127.0.0.1:5173` (Vite proxies `/api/*` to `http://127.0.0.1:3000`)
- Backend API: `http://127.0.0.1:3000`

## 6. Production Mode (Localhost Only)
```bash
npm run build
npm run start:prod
```
- Express serves `client/dist/` and `/api/*` on `http://127.0.0.1:3000`.

## 7. Running Tests
```bash
npm test
```

## 8. Backup & Restore
- **Create Backup**: Open **Settings** -> **Database Backup & Restore** -> **Backup Database**. Files are written to `server/storage/backups/pfm-backup-*.db` using `better-sqlite3` online backup.
- **Restore Backup**: Click **Restore** next to any saved backup or **Restore from File** to select a `.db` file. The server validates SQLite headers, `PRAGMA integrity_check`, required tables, and single-user account integrity, saves an automatic `pre-restore-recovery-*.db` snapshot in `server/storage/backups/`, and restores safely with rollback protection.

## 9. Security Audit & Dependencies
- Server dependencies pin patched transitive packages (`glob@^14.0.9`, `unzipper@^0.12.5`, `uuid@^11.1.1`) via `npm` `overrides` in `server/package.json` under `exceljs@4.4.0`, yielding `0` known production or development npm audit vulnerabilities while keeping PDFKit and ExcelJS reports intact.
