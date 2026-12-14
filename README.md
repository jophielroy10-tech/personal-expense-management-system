# Personal Finance Manager

A local-first **Personal Expense and Savings Management System** built with React, Vite, Tailwind CSS, Recharts, Node.js, Express, and SQLite.

> **Security & Architecture**: The Express API and SQLite database run strictly locally on `127.0.0.1:3000` (no public database port, no wildcard credential CORS, no exposed API keys). Access locally at `http://127.0.0.1:5173` / `http://localhost:5173`, or share securely over HTTPS with friends through a **Cloudflare Quick Tunnel** (`https://*.trycloudflare.com`) proxied via Vite, with isolated per-user accounts.

## Technology Stack

- **Frontend**: React 19, Vite 8, React Router, Tailwind CSS 4 (`@tailwindcss/vite`), Recharts, Lucide React (JavaScript & JSX only)
- **Backend**: Node.js, Express 5, SQLite (`better-sqlite3`), `@google/genai` (Gemini API + optional OpenAI-compatible + local deterministic analytical fallback), `bcrypt`, `express-session` (SQLite session store), `zod`, `helmet`, `cors`, `express-rate-limit`, `exceljs`, `pdfkit`, `dotenv`
- **Currency**: INR (`₹`) stored strictly as integer paise (`₹100 = 10000 paise`)

## Installation

From the project root (`d:\expenser`):

```bash
npm run install:all
```

## Environment Configuration

Configure `server/.env` (see `server/.env.example`) and `client/.env` (optional overrides; see `client/.env.example`). Never commit real secrets or database files to Git.

### Backend Variables (`server/.env` / Render Web Service)

| Variable | Purpose | Required | Dev Example | Production Example (Render) | Secret | Configure At |
|---|---|---|---|---|---|---|
| `NODE_ENV` | Runtime mode | Optional | `development` | `production` | No | Server / Render |
| `HOST` | Bind interface | Optional | `127.0.0.1` | `0.0.0.0` | No | Server / Render |
| `PORT` | HTTP listen port | Optional | `3000` | Injected by Render | No | Server / Render |
| `CLIENT_ORIGIN` | Primary allowed frontend URL | Yes (Prod) | `http://127.0.0.1:5173` | `https://your-app.pages.dev` | No | Server / Render |
| `ALLOWED_ORIGINS` | Extra trusted CORS origins | Optional | *(empty)* | `https://custom.example.com` | No | Server / Render |
| `SESSION_SECRET` | Cookie signing secret (>=32 chars) | Yes | `<random-hex-placeholder>` | `<strong-render-secret>` | **Yes** | Server / Render |
| `SUPERADMIN_EMAIL` | Initial Super Admin email | Optional | `superadmin@gmail.com` | `admin@yourdomain.com` | No | Server / Render |
| `SUPERADMIN_PASSWORD` | Initial seed passphrase (>=12 chars; only used on fresh empty DB) | Fresh DB only | *(strong passphrase)* | `<strong-secret-passphrase>` | **Yes** | Server / Render |
| `TRUST_PROXY` | Proxy hop trust for Express | Optional | `loopback` | `1` | No | Server / Render |
| `COOKIE_SECURE` | Session cookie HTTPS flag | Optional | `auto` | `true` | No | Server / Render |
| `COOKIE_SAMESITE` | Cookie SameSite policy | Optional | `lax` | `lax` | No | Server / Render |
| `ALLOW_CLOUDFLARE_QUICK_TUNNEL` | Allow `*.trycloudflare.com` CORS | Optional | `true` | `false` | No | Server / Render |
| `REQUIRE_PERSISTENT_STORAGE` | Fail startup if storage is missing/ephemeral | Optional | `false` *(dev)* | `true` *(auto when `RENDER=true`)* | No | Server / `render.yaml` |
| `DB_PATH` | SQLite file path | Optional | `./database/personal_finance.db` | `/var/data/personal_finance.db` | No | Server / Render Disk |
| `RECEIPTS_DIR` | Private receipt upload dir | Optional | `./storage/receipts` | `/var/data/receipts` | No | Server / Render Disk |
| `BACKUPS_DIR` | SQLite backup snapshot dir | Optional | `./storage/backups` | `/var/data/backups` | No | Server / Render Disk |
| `GEMINI_API_KEY` | Google Gemini AI & OCR Vision key | Optional | `<placeholder>` | `<secret-gemini-key>` | **Yes** | Server / Render |
| `OPENAI_API_KEY` | OpenAI-compatible fallback key | Optional | `<placeholder>` | `<secret-openai-key>` | **Yes** | Server / Render |

### Frontend & Cloudflare Pages Variables

| Variable | Purpose | Required | Dev Example | Production Example | Secret | Configure At |
|---|---|---|---|---|---|---|
| `VITE_API_BASE_URL` | Frontend API prefix | Optional | `/api` | `/api` | No | `client/.env` / Pages Build Env |
| `BACKEND_URL` | Upstream origin for `/api/*` Pages Function (`client/functions/api/[[path]].js`) | Yes (Cloudflare Pages) | `http://127.0.0.1:3000` (with `ALLOW_LOCAL_HTTP_BACKEND=true`) | `https://your-backend.onrender.com` | No *(server-side Function env, not `VITE_`)* | Cloudflare Pages Runtime Env |

> **Render Storage & Single-Instance Note (`render.yaml`)**: Production SQLite WAL + private receipts + backups require a Render Persistent Disk mounted at `/var/data` (available on eligible paid Render plans such as `starter`) and **strictly 1 backend instance** (`numInstances: 1`, autoscaling disabled). Because environment variables alone cannot block platform scaling, verify Instances = `1` and mount `/var/data` in the Render Dashboard when deploying. See [Render Persistence & Cloud Migration Checklist](docs/DATABASE.md#render-cloud-migration-checklist). **Cloud deployment has not been performed.**
>
> **Dependency Security:** `server/package.json` applies verified `overrides` under `exceljs@4.4.0` (`glob@^14.0.9`, `unzipper@^0.12.5`, `uuid@^11.1.1`), resolving all known production and development npm vulnerabilities (`0` moderate / `0` high / `0` critical) while preserving full Excel and PDF reporting.

## Database Setup

SQLite migrations in `server/database/migrations/` (`001` through `015`) execute automatically in order when the server starts (`initDatabase()`), creating `server/database/personal_finance.db` with `WAL` mode and `PRAGMA foreign_keys = ON`. On fresh database initialization, configured Super Admin credentials are seeded safely; friends/users can register isolated accounts via `/register` or `/setup`.

## Development Commands

Start both Express (`http://127.0.0.1:3000`) and Vite (`http://127.0.0.1:5173`) concurrently:

```bash
cd D:\expenser
npm run dev
```

Or run separately:

```bash
npm run dev:server
npm run dev:client
```

## Sharing with Friends via Cloudflare Tunnel (Multi-User)

You can expose your local Vite frontend over an HTTPS **Cloudflare Quick Tunnel** while keeping the Express backend (`127.0.0.1:3000`) and SQLite database strictly on your computer.

### Prerequisite
Install `cloudflared` once on Windows (if not already installed):

```powershell
winget install --id Cloudflare.cloudflared -e
```

### Case 1: Your localhost (`npm run dev`) is ALREADY running
Run the script with `-TunnelOnly` (or directly `.\start-cloudflare.ps1` — it detects running local Expenser servers automatically without creating duplicates):

```powershell
cd d:\expenser
.\start-cloudflare.ps1 -TunnelOnly
```

Or run `cloudflared` directly in a new PowerShell window:

```powershell
cloudflared tunnel --url http://127.0.0.1:5173 --no-autoupdate
```

### Case 2: Starting everything from scratch in one command
```powershell
cd d:\expenser
.\start-cloudflare.ps1
```

Wait a few seconds for the terminal to print your public URL:
- **Public Share URL**: `https://<random-name>.trycloudflare.com`
- **Friend Sign-Up URL**: `https://<random-name>.trycloudflare.com/register`

Press `Ctrl+C` in the Cloudflare terminal when you want to stop sharing.

### How Friends Create Their Own Account
1. Send your friends the generated `https://<random-name>.trycloudflare.com` URL.
2. On the login page, they click **Create a new account** (or open `/register`) and sign up with their own Name, Email, and Password.
3. Each account receives isolated default INR categories, transactions, budgets, savings goals, analytics, reports, and AI financial insights. Only the primary host workspace account or Super Admin can create or restore full-database `.db` backups.
4. On the login page, users can click **Forgot password?** (to submit a reset request and apply a 1-time reset code from Super Admin) or **Change password** (to change their password with their current password).

### Super Admin Console
- On a fresh empty database, configure `SUPERADMIN_EMAIL` and a strong `SUPERADMIN_PASSWORD` (at least 12 characters with uppercase, lowercase, digit, and symbol) in `server/.env` (or Render environment variables) before booting the backend so the initial `superadmin` account is seeded securely with a one-way `bcrypt` hash. Existing databases preserve their stored Super Admin account and password hash automatically without needing `SUPERADMIN_PASSWORD` kept in `.env`.
- Sign in at `/login` with your configured Super Admin credentials to unlock **Super Admin** (`/superadmin`) in the sidebar.
- Only `superadmin` can view all registered accounts, monitor cross-user activity (transactions, budgets, goals, AI chats), generate/view 1-time reset codes, and directly reset any user's password. Passwords are stored securely using one-way `bcrypt` hashes and are never readable in plain text.

See [Cloudflare Setup Guide](CLOUDFLARE_SETUP.md) for manual 3-terminal startup, custom hostnames, and troubleshooting.

## Production Build & Startup Commands

Build the frontend bundle (`client/dist`) and start Express serving both the API and static UI strictly on `http://127.0.0.1:3000`:

```bash
npm run build
npm run start:prod
```

*(Alternatively set `NODE_ENV=production` in `server/.env` and run `npm start`.)*

## Testing Commands

```bash
npm test
```

## Backup & Restore Instructions

### Creating a Backup
1. Sign in and navigate to **Settings** -> **Database Backup & Restore**.
2. Click **Backup Database** (or call `POST /api/backup`).
3. Express runs SQLite's native online backup API (`db.backup`) and stores a `.db` snapshot in `server/storage/backups/`.
4. Use **Download** to save an offline copy to another local folder if desired.

### Restoring from a Backup
1. In **Settings** -> **Database Backup & Restore**, click **Restore** on a listed backup in `server/storage/backups/`, or click **Restore from File** to upload a `.db` snapshot.
2. Before overwriting the active database, the server validates the SQLite 3 header, runs `PRAGMA integrity_check`, verifies required schema tables and single-user account integrity, and creates a pre-restore recovery snapshot (`pre-restore-recovery-*.db`) inside `server/storage/backups/`.
3. If restoration fails at any step, the server automatically rolls back to the recovery snapshot.

## AI Financial Intelligence

Navigate to **AI Advisor** (`/ai-advisor`) or click the notification bell in the top bar:
- **Advisor & Insights**: Analyzes income, expenses, daily average spend, remaining budget, savings, spending patterns (unusual jumps, repeated small purchases, recurring commitments), and personalized recommendations.
- **Expense Predictions**: Estimates month-end and next-month expenses plus category-wise overrun risks (clearly labeled as non-guaranteed statistical estimates; omitted when insufficient history exists).
- **Smart Budget & Goals Advisor**: Evaluates unrealistic or high-burn-rate budgets, calculates remaining daily allowance, tracks goal timelines, and requires explicit user confirmation before applying recommended budget limits.
- **AI Chat Assistant**: Multi-turn natural-language assistant using predefined, parameterized SQLite tools (`ai_chat_sessions` / `ai_chat_messages`).
- **Smart Alerts & AI PDF Reports**: Deduplicated alerts (`ai_notifications`) and AI-enriched downloadable `.pdf` reports across current month, previous month, custom range, and annual scopes.

## Documentation

- [Setup Guide](docs/SETUP.md)
- [Database Schema](docs/DATABASE.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
