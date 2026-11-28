# KoboPath — Personal Finance Tracker

A full-stack personal finance tracker for recording income and expenses, setting monthly budgets, and working toward savings goals — with charts, CSV export, and email/Google sign-in.

**Live app:** https://finance-tracker-client-three.vercel.app
**API:** https://finance-tracker-api-kappa.vercel.app/api

---

## Features

- **Authentication** — email/password sign-up with email verification codes, password reset by email, Google sign-in, per-account lockout after repeated failed logins
- **Accounts** — track balances per bank/cash/card/wallet account and transfer between them without skewing income or spending
- **Transactions** — add, edit, and delete income/expense records, attach them to an account, filter them, and export to CSV
- **Budgets** — set a monthly limit per category and track spending against it
- **Savings goals** — create goals with target amounts and dates, and contribute toward them
- **Reports & dashboard** — spending trends and category breakdowns rendered with Recharts
- **Settings** — update your name and preferred currency, or delete your account
- **Theme** — light/dark mode with the choice persisted locally

## Tech Stack

| Layer | Stack |
|---|---|
| Frontend | React 19, Vite, React Router 7, Axios, Recharts |
| Backend | Node.js, Express, Prisma, Zod |
| Database | PostgreSQL (Neon) |
| Auth | JWT, bcryptjs, Google Identity Services |
| Email | Nodemailer (Gmail SMTP) |
| Hosting | Vercel (client + API) |

## Project Structure

```
.
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/       # Layout, ProtectedRoute, ThemeToggle, GoogleButton, ...
│   │   ├── context/          # AuthContext, ThemeContext
│   │   ├── pages/            # Dashboard, Transactions, Budgets, Goals, Reports, Settings, auth pages
│   │   ├── api.js            # Axios instance (base URL from VITE_API_URL)
│   │   └── main.jsx
│   └── vercel.json
└── server/                  # Express + Prisma API
    ├── api/index.js          # Vercel serverless entry point
    ├── prisma/schema.prisma  # Database schema (User, Account, Transaction, Budget, SavingsGoal)
    ├── src/
    │   ├── routes/           # auth, accounts, transactions, budgets, goals, reports
    │   ├── middleware/       # JWT auth
    │   ├── lib/              # prisma client, mailer, rate limiting, categories, asyncHandler
    │   └── index.js          # Express app
    └── vercel.json
```

## API Overview

All routes are served under `/api`:

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/auth/signup` | Create an account (sends a verification code) |
| `POST` | `/api/auth/login` | Log in and receive a JWT |
| `POST` | `/api/auth/google` | Sign in with a Google ID token |
| `POST` | `/api/auth/verify-email` | Confirm the emailed verification code |
| `POST` | `/api/auth/resend-code` | Re-send the verification code |
| `POST` | `/api/auth/forgot-password` | Email a password-reset link (always returns `200`) |
| `POST` | `/api/auth/reset-password` | Set a new password from a reset token and sign in |
| `POST` | `/api/auth/demo` | Start a throwaway demo session with sample data (deleted after 24 hours) |
| `PATCH` | `/api/auth/me` | Update the signed-in user |
| `GET/POST/PUT/DELETE` | `/api/accounts` | Manage accounts (balances are computed from their transactions) |
| `POST` | `/api/accounts/transfer` | Move money between two accounts as a linked pair |
| `GET/POST/PUT/DELETE` | `/api/transactions` | Manage transactions (`/export` returns CSV, `?accountId=` filters) |
| `GET/POST/DELETE` | `/api/budgets` | Manage monthly category budgets |
| `GET/POST/DELETE` | `/api/goals` | Manage savings goals (`/:id/contribute`) |
| `GET` | `/api/reports/trend` | Spending trend data for charts |
| `GET` | `/api/health` | Health check |

## Local Development

### 1. Backend

```bash
cd server
npm install                 # also runs `prisma generate`
cp .env.example .env        # then fill in the values
npm run prisma:migrate      # create/apply database migrations
npm run dev                 # http://localhost:4000
```

### 2. Frontend

```bash
cd client
npm install
# set VITE_API_URL in client/.env to http://localhost:4000/api
npm run dev
```

## Environment Variables

### `server/.env`

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (e.g. Neon pooler URL, used at runtime) |
| `DIRECT_URL` | Direct (non-pooled) connection string, used by the Prisma CLI for schema changes |
| `JWT_SECRET` | Secret used to sign auth tokens |
| `PORT` | Local port (defaults to `4000`) |
| `CLIENT_ORIGIN` | Allowed browser origin(s), comma-separated |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GMAIL_USER` | Gmail address used to send verification codes |
| `GMAIL_APP_PASSWORD` | Gmail app password for SMTP |
| `ANTHROPIC_API_KEY` | Optional. Turns on the AI import assistant (an Anthropic API key from console.anthropic.com). Without it the AI buttons are hidden |
| `AI_MODEL` | Optional. Claude model for the import assistant; defaults to `claude-haiku-5-5` |
| `AI_CHAT_MODEL_FAST` | Optional. Model for everyday assistant questions; defaults to `claude-haiku-5-5` |
| `AI_CHAT_MODEL_DEEP` | Optional. Model for questions that need reasoning (affordability, planning, "why"); defaults to `claude-opus-5-5` |
| `AI_CHAT_MODEL` | Optional. Forces one model for every assistant question, overriding the two above |
| `INBOUND_ADDRESS` | Optional. Address of your inbound email service (e.g. `abc123@inbound.postmarkapp.com`). Turns on bank alert forwarding: each user gets `abc123+<token>@…` |
| `INBOUND_WEBHOOK_SECRET` | Optional. Shared secret the inbound email service sends to `POST /api/inbound/email` or `/raw` (as the Basic auth password or `?key=`). For Cloudflare Email Routing (free, needs your own domain) see `cloudflare/README.md` |
| `BASE_CURRENCY` | Optional. The currency amounts are stored in; defaults to `NGN`. Choosing another currency in Settings converts what's shown at today's rate (from open.er-api.com, with the jsDelivr currency-api as backup, cached for 6 hours) |

### `client/.env`

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | Base URL of the API, including `/api` |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth client ID |

> ⚠️ Never commit `.env` files. They are listed in `.gitignore`.

## Deployment

Both halves deploy to Vercel as two separate projects:

| Project | Root Directory | Notes |
|---|---|---|
| `client` | `client` | Vite static build |
| `server` | `server` | Express app served as a serverless function via `api/index.js` |

Environment variables must be set in each Vercel project (see the tables above). For the API, `CLIENT_ORIGIN` must contain the deployed frontend URL, and the frontend's `VITE_API_URL` must point at the API URL — **including the `/api` suffix**. Since Vite inlines `VITE_*` variables at build time, the frontend must be redeployed after changing them.

### Database schema changes

The API's `vercel-build` script (`server/scripts/vercel-build.mjs`) runs `prisma db push` on **production** deploys, so new tables and columns are created before the new code serves traffic. `db push` refuses changes that would lose data, so it only ever adds. Preview deploys skip it, so unmerged branches never touch the production database. If the push fails (for example `DIRECT_URL` isn't set for Production), the build still succeeds and features that need the new schema fall back safely; fix the variable and redeploy.

Prisma on Vercel requires the additional binary target declared in `prisma/schema.prisma`:

```prisma
generator client {
  provider      = "prisma-client-js"
  binaryTargets = ["native", "rhel-openssl-3.0.x"]
}
```
