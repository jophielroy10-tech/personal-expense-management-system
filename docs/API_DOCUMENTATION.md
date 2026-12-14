# API Documentation

Base URL: `http://127.0.0.1:3000/api` (proxied at `/api` in Vite dev mode).

All private endpoints require an authenticated `HttpOnly` session cookie (`pfm.sid`). All mutating requests (`POST`, `PUT`, `DELETE`) require the `X-CSRF-Token` header issued in `/api/auth/status`, `/api/auth/setup`, `/api/auth/login`, or `/api/auth/me`.

## Health & Authentication
- `GET /api/health` — Returns API and SQLite database status.
- `GET /api/auth/status` — Returns `{ setupRequired, authenticated, csrfToken }`.
- `POST /api/auth/setup` — Creates the single local user account (`{ name, email, password }`). Disabled (`403`) once an account exists.
- `POST /api/auth/login` — Authenticates `{ email, password }` (rate-limited).
- `POST /api/auth/logout` — Destroys the active session and clears cookie.
- `GET /api/auth/me` — Returns current user profile and `app_settings` (`401` if unauthenticated).
- `PUT /api/auth/theme` — Persists `{ theme: 'light' | 'dark' | 'system' }`.

## Categories & Transactions
- `GET /api/categories?type=income|expense` — Lists user categories.
- `POST /api/categories` — Creates a custom category (`{ name, type, color? }`).
- `GET /api/transactions` — Lists filtered transactions (`type`, `categoryId`, `paymentMethod`, `search`, `preset`, `startDate`, `endDate`, `page`, `limit`).
- `POST /api/transactions` — Creates a transaction (`{ type, amountPaise, categoryId, description, paymentMethod, transactionDate }`).
- `PUT /api/transactions/:id` — Updates a transaction.
- `DELETE /api/transactions/:id` — Deletes a transaction.

## Dashboard & Analytics
- `GET /api/dashboard/summary?preset=...&startDate=...&endDate=...&month=YYYY-MM` — Summary cards, `remainingBudget` (`totalBudget`, `totalExpenses`, `remainingBudget`, `budgetUsagePercentage`, `isBudgetExceeded`, `exceededAmount`), 6-month charts, top expense categories, recent transactions, and savings overview.
- `GET /api/analytics/monthly?year=...&month=...&preset=...&startDate=...&endDate=...` — Period totals, monthly series, month-over-month deltas, and 12-month annual overview.
- `GET /api/analytics/categories?year=...&month=...&preset=...&startDate=...&endDate=...` — Category-wise spending breakdown and percentages.

## Smart Savings Suggestions
- `GET /api/suggestions` — Runs deterministic rule-based analysis over real SQLite records and returns structured suggestions (`title`, `explanation`, `supportingFigures`, `category`, `recommendedAction`, `severity`).

## Monthly Budgets
- `GET /api/budgets?month=YYYY-MM` — Lists budgets with spent, remaining, percentage used, and alert levels (`healthy`, `warning`, `critical`, `reached`, `exceeded`).
- `POST /api/budgets` — Creates a category or overall monthly budget (`{ categoryId, month, limitPaise, warningThresholdPct?, criticalThresholdPct? }`).
- `PUT /api/budgets/:id` — Updates a budget limit and thresholds.
- `DELETE /api/budgets/:id` — Deletes a budget.
- `GET /api/budgets/monthly?month=YYYY-MM` / `PUT /api/budgets/monthly` — Overall monthly budget helper.
- `PUT /api/budgets/thresholds` — Updates global warning thresholds (`{ warningPct, criticalPct }`).

## Savings Goals & Contributions
- `GET /api/goals` — Lists all savings goals and summary totals.
- `GET /api/goals/:id` — Returns goal details and chronological contribution history.
- `POST /api/goals` — Creates a goal (`{ name, targetAmountPaise, currentAmountPaise?, targetDate?, description?, status? }`).
- `PUT /api/goals/:id` — Updates a goal.
- `DELETE /api/goals/:id` — Deletes a goal and its contributions.
- `POST /api/goals/:id/contributions` — Allocates funds (`{ amountPaise, contributionDate, note? }`) without creating duplicate cash-flow transactions.
- `PUT /api/goals/:id/contributions/:contributionId` — Updates a contribution and recalculates goal progress.
- `DELETE /api/goals/:id/contributions/:contributionId` — Removes a contribution and recalculates goal progress.

## Reports (Excel & PDF)
- `GET /api/reports/excel?preset=...&year=...&startDate=...&endDate=...` — Downloads a multi-worksheet `.xlsx` workbook via ExcelJS.
- `GET /api/reports/pdf?preset=...&year=...&startDate=...&endDate=...` — Downloads a formatted `.pdf` report via PDFKit.

## Backup & Restore
- `GET /api/backup` — Lists `.db` files in `server/storage/backups/`.
- `POST /api/backup` — Creates an online SQLite backup in `server/storage/backups/`.
- `GET /api/backup/download/:filename` — Downloads a saved backup file.
- `POST /api/backup/restore` — Validates and restores `{ filename }` from `server/storage/backups/` after saving a pre-restore recovery snapshot.
- `POST /api/backup/restore-upload` — Accepts raw `application/octet-stream` `.db` upload, validates SQLite integrity and schema, creates a pre-restore recovery snapshot, and restores safely.

## AI Financial Intelligence (`/api/ai`)
All `/api/ai/*` endpoints require session authentication (`requireAuth`), CSRF protection (`X-CSRF-Token`) on mutations, and rate limiting on AI generation/chat routes.
- `GET /api/ai/status` (`?ping=true` optional) — Reports active AI provider (`gemini`, `openai`, or `local-fallback`) without exposing API keys.
- `GET /api/ai/advisor` — Complete financial analysis, smart spending patterns, executive summary, predictions, budget advice, and synced alerts.
- `GET /api/ai/predictions` — Statistical end-of-month, next-month, and category-wise spending estimates (`isEstimate: true`).
- `GET /api/ai/budget-recommendations` — Evaluates budgets and suggests adjustments or new category limits.
- `POST /api/ai/budget-recommendations/apply` — Applies an explicitly confirmed (`confirmed: true`) budget recommendation.
- `GET /api/ai/alerts` — Lists deduplicated smart notifications.
- `PATCH /api/ai/alerts/:id/read` / `PATCH /api/ai/alerts/:id/dismiss` / `POST /api/ai/alerts/mark-all-read` — Notification state updates.
- `GET /api/ai/chat/sessions`, `GET /api/ai/chat/sessions/:id`, `DELETE /api/ai/chat/sessions/:id`, `POST /api/ai/chat` — Multi-turn SQLite-grounded AI Financial Chat Assistant.
