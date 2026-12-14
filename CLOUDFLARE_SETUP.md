# Cloudflare Quick Tunnel Setup Guide

This guide explains how to expose **Personal Finance Manager** securely over HTTPS using a **Cloudflare Quick Tunnel** while keeping the Express backend (`127.0.0.1:3000`) and SQLite database (`server/database/personal_finance.db`) strictly local.

## Architecture

```
Browser (HTTPS https://<tunnel>.trycloudflare.com)
   └─▶ Cloudflare Edge ─▶ cloudflared ─▶ Vite Frontend (0.0.0.0:5173)
                                               └─▶ /api proxy ─▶ Express API (127.0.0.1:3000) ─▶ SQLite
```

- **Single public entry point**: In Quick Tunnel mode, only the Vite frontend (`5173`) is exposed through Cloudflare while Express stays on `127.0.0.1:3000`. In permanent cloud deployment (`Cloudflare Pages` + `Render`), Cloudflare Pages Functions (`client/functions/api/[[path]].js`) proxy same-origin `/api/*` requests directly to `BACKEND_URL` (`https://<render-app>.onrender.com`).
- **Same-origin API routing**: All frontend API calls use `VITE_API_BASE_URL` (defaulting to `/api`) via `credentials: 'include'`.
- **HTTPS-aware session cookies**: Express uses `TRUST_PROXY` (`loopback` locally / `1` on Render), `COOKIE_SECURE` (`auto` locally / `true` in production), and `COOKIE_SAMESITE=lax`, issuing `Secure; HttpOnly; SameSite=Lax` cookies cleanly on both desktop and mobile Safari.

---

## 1. Required Prerequisites

- **Node.js `>= 22.12.0 < 25`** and **npm**
- **Cloudflare Tunnel CLI (`cloudflared`)**
  - Verify installation:
    ```powershell
    cloudflared --version
    ```
  - Install on Windows (if missing):
    ```powershell
    winget install --id Cloudflare.cloudflared -e
    ```
- **Project dependencies** installed from `d:\expenser`:
  ```powershell
  npm run install:all
  ```

---

## 2. Environment Configuration

Never commit real secrets (`SESSION_SECRET`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `SUPERADMIN_PASSWORD`) to documentation or git. Always use placeholders in `.env.example`.

### Backend (`server/.env`)

Copy `server/.env.example` to `server/.env` if not already present, and confirm these values:

```env
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
CLIENT_ORIGIN=http://127.0.0.1:5173
ALLOW_CLOUDFLARE_QUICK_TUNNEL=true
ALLOWED_ORIGINS=
TRUST_PROXY=loopback
COOKIE_SECURE=auto
COOKIE_SAMESITE=lax
DB_PATH=./database/personal_finance.db
RECEIPTS_DIR=./storage/receipts
BACKUPS_DIR=./storage/backups
SESSION_SECRET=<your-strong-random-hex-secret>
SESSION_COOKIE_NAME=pfm.sid
BCRYPT_ROUNDS=12
LOGIN_RATE_LIMIT_MAX=10
```

- `HOST=127.0.0.1` keeps Express bound to loopback in local dev (`0.0.0.0` is supported for Render production containers).
- `ALLOW_CLOUDFLARE_QUICK_TUNNEL` defaults to `true` in development and `false` in production so untrusted `*.trycloudflare.com` origins stay blocked on Render.
- `TRUST_PROXY`, `COOKIE_SECURE`, and `COOKIE_SAMESITE` configure reverse-proxy header trust and session cookie security cleanly across local Vite proxy and Cloudflare Pages -> Render.

### Frontend (`client/.env`) & Cloudflare Pages Proxy

Copy `client/.env.example` to `client/.env` if needed:

```env
VITE_API_BASE_URL=/api
VITE_HOST=0.0.0.0
VITE_PORT=5173
VITE_API_PROXY_TARGET=http://127.0.0.1:3000
VITE_ALLOW_TRYCLOUDFLARE=true
VITE_ALLOWED_HOSTS=.trycloudflare.com
```

For permanent Cloudflare Pages hosting, configure `BACKEND_URL=https://<your-render-service>.onrender.com` in **Cloudflare Pages → Settings → Environment variables** (server-side for Pages Functions — never put secrets or `BACKEND_URL` in `VITE_*` variables). Pair with the repository's [`render.yaml`](render.yaml) single-instance (`numInstances: 1`) `/var/data` persistent disk configuration for the Render backend; **live cloud deployment has not been performed yet.**

---

## 3. Local Development Startup (Without Tunnel)

Run both services locally:

```powershell
cd d:\expenser
npm run dev
```

- Local Frontend: `http://127.0.0.1:5173` (or `http://localhost:5173`)
- Local Backend API: `http://127.0.0.1:3000` (health check at `http://127.0.0.1:3000/api/health`)

---

## 4. Cloudflare Startup

### Option A: Automated Script (Recommended)

From the project root (`d:\expenser`):

```powershell
.\start-cloudflare.ps1
```

If PowerShell blocks script execution for the current session:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\start-cloudflare.ps1
```

The script automatically:
1. Checks ports `3000` and `5173`: starts Express + Vite cleanly if stopped, or attaches to your already-running Expenser localhost instance without creating duplicates.
2. Starts Express on `http://127.0.0.1:3000` and waits for `/api/health`.
3. Starts Vite on `http://0.0.0.0:5173` and waits until it responds on `http://127.0.0.1:5173`.
4. Starts `cloudflared tunnel --url http://127.0.0.1:5173 --no-autoupdate`.
5. Extracts and prints the generated `https://*.trycloudflare.com` share URL and `/register` sign-up URL, and keeps running until `Ctrl+C`.

If `npm run dev` is already running in another terminal and you want to attach **only** the Cloudflare tunnel:

```powershell
.\start-cloudflare.ps1 -TunnelOnly
```

### Option B: Manual Startup (Three Separate PowerShell Terminals)

**Terminal 1 — Express Backend (`127.0.0.1:3000`):**
```powershell
cd d:\expenser\server
npm run start
```

**Terminal 2 — Vite Frontend (`0.0.0.0:5173`):**
```powershell
cd d:\expenser\client
npm run dev
```

**Terminal 3 — Cloudflare Quick Tunnel:**
```powershell
cloudflared tunnel --url http://127.0.0.1:5173 --no-autoupdate
```

---

## 5. How to Obtain the Public URL

- **Automated script**: `start-cloudflare.ps1` prints a green summary box containing `Public HTTPS URL : https://<random-words>.trycloudflare.com`.
- **Manual terminal**: Watch Terminal 3 (`cloudflared`) for a box like:
  ```text
  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):
  https://<random-words>.trycloudflare.com
  ```

Because Quick Tunnel URLs change on every restart, never hardcode a temporary URL in `client/vite.config.js` or `server/.env`.

---

## 6. How to Update the Allowed Hostname

- **Quick Tunnels (`*.trycloudflare.com`)**: Supported automatically because `VITE_ALLOW_TRYCLOUDFLARE=true` includes `.trycloudflare.com` in Vite `server.allowedHosts`, and `ALLOW_CLOUDFLARE_QUICK_TUNNEL=true` enables strict regex validation (`^https://[a-z0-9-]+\.trycloudflare\.com$`) in Express CORS.
- **Custom or Named Cloudflare Tunnel Hostnames** (e.g. `https://finance.yourdomain.com`):
  1. Add the hostname to `client/.env`:
     ```env
     VITE_ALLOWED_HOSTS=.trycloudflare.com,finance.yourdomain.com
     ```
  2. Add the full origin to `server/.env`:
     ```env
     ALLOWED_ORIGINS=https://finance.yourdomain.com
     ```
  3. Restart both servers so Vite and Express load the updated `.env` values.

---

## 7. Troubleshooting

### 404 Errors on `/api/...` or Frontend Routes
- Verify Express is running on `http://127.0.0.1:3000/api/health` and Vite is proxying `/api` to `http://127.0.0.1:3000` (`VITE_API_PROXY_TARGET`).
- Check browser DevTools -> Network tab: all API calls must go to `/api/...` on the tunnel host (never `:3000` or `:5000` directly from the browser).
- Valid API sub-routes include `/api/health`, `/api/auth/status`, `/api/auth/setup`, `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/dashboard/summary`, `/api/transactions`, `/api/categories`, `/api/analytics/monthly`, `/api/analytics/categories`, `/api/budgets`, `/api/goals`, `/api/suggestions`, `/api/reports/excel`, `/api/reports/pdf`, `/api/backup`, and `/api/ai/*`. Calling `/api/dashboard`, `/api/analytics`, or `/api/reports` without their sub-route intentionally returns `404`.
- Ensure no old server process from another session is occupying port `3000` or `5173`.

### Login, Session, CORS, or CSRF Errors
- Confirm `server/.env` has `ALLOW_CLOUDFLARE_QUICK_TUNNEL=true` and `COOKIE_SECURE=auto` (or `ALLOWED_ORIGINS` set if using a custom domain), then restart Express.
- Check that cookies are not blocked in the browser (`pfm.sid` must be accepted for the tunnel hostname; note `SameSite=Lax` + `HttpOnly` + `Secure` over HTTPS).
- If `CSRF_TOKEN_MISSING` or `CSRF_TOKEN_INVALID` occurs after restarting the server, reload the page (`GET /api/auth/status` refreshes the CSRF token automatically) and ensure requests go through `/api` on the same origin with `credentials: 'include'`.
- Multi-user account creation: `/api/auth/setup` is used only for the initial account (`countUsers() === 0`), while `/api/auth/register` (UI route `/register`) allows additional friends and users to create their own isolated accounts at any time. Full SQLite `.db` backup/restore (`/api/backup`) is restricted to the primary workspace owner.

### Vite Blocked-Host Errors (`Blocked request. This host (...) is not allowed.`)
- Ensure `client/.env` (or environment variables) contains `VITE_ALLOW_TRYCLOUDFLARE=true` and `.trycloudflare.com` in `VITE_ALLOWED_HOSTS`.
- If using a custom domain, add it to `VITE_ALLOWED_HOSTS` in `client/.env`.
- Restart Vite after editing `client/.env`.

---

### `DNS_PROBE_FINISHED_NXDOMAIN` When Opening the Tunnel URL
- **Too early click / negative DNS cache**: Cloudflare Quick Tunnel subdomains (`*.trycloudflare.com`) can take 5–15 seconds to propagate in DNS after being created. Clicking immediately causes Windows and Chrome/Edge to cache `NXDOMAIN`. Wait a few seconds and flush DNS:
  ```powershell
  ipconfig /flushdns
  ```
  In Edge/Chrome, you can also clear the browser host cache at `edge://net-internals/#dns` or `chrome://net-internals/#dns` (**Clear host cache**).
- **ISP DNS lag or blocking**: Some ISP DNS servers fail or delay resolving brand-new `*.trycloudflare.com` subdomains. Enable **Use secure DNS** -> **Cloudflare (1.1.1.1)** in Chrome/Edge Privacy & Security settings (or set Windows DNS to `1.1.1.1`), or share the link via your phone on mobile data if needed.

### `cloudflared` Fails with `x509: certificate signed by unknown authority`
- This indicates an antivirus HTTPS scanner, corporate TLS-inspecting proxy, or system CA trust issue when `cloudflared.exe` connects to `https://api.trycloudflare.com/tunnel`.
- Ensure your Windows clock is synchronized, and if behind a custom root CA / TLS proxy, install/configure that root certificate cleanly in Windows or pass the proxy CA via `SSL_CERT_FILE` before starting `cloudflared`.

## 8. How to Stop All Processes

- **When using `start-cloudflare.ps1`**: Press `Ctrl+C` in the PowerShell window. The script's `finally` cleanup stops `cloudflared`, Vite (`5173`), and Express (`3000`) automatically.
- **When running manually**: Press `Ctrl+C` in each of the three terminals.
- **Check or force-stop lingering processes on ports `3000` or `5173`**:
  ```powershell
  Get-NetTCPConnection -State Listen -LocalPort 3000,5173 -ErrorAction SilentlyContinue |
    Select-Object LocalPort, OwningProcess -Unique

  # Stop by PID if needed (replace <PID> with OwningProcess)
  Stop-Process -Id <PID> -Force
  ```
