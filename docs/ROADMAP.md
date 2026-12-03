# KoboPath — Product & Technical Roadmap

**Purpose.** This is the working roadmap for turning KoboPath from a polished manual
tracker into a product that can compete in the international personal-finance category.
It records where we are, what is missing, what is deliberately out of scope, and the
order things should be built in.

**How to use it.** Each phase below is independently shippable. Pick the next item, ship
it, then update this file. Anything marked `⛔ gated` needs money, a vendor, or legal
review before it can start.

**Current state snapshot.** Verified against the code at commit `5d843c8` (2026-11-28).
Since the previous snapshot (`e92bb9e`), password reset, login lockout + security headers,
accounts with balances and transfers, and CSV import with duplicate detection and
categorisation rules have shipped, along with a marketing landing page and the KoboPath
rebrand.

| Legend | Meaning |
|---|---|
| **S** | ≤ 1 day |
| **M** | 2–4 days |
| **L** | 1–2 weeks |
| **XL** | multi-week / needs design + iteration |
| `⛔ gated` | needs paid infra, a vendor contract, or compliance work |

---

## 1. Snapshot of what exists today

**Data model** (`server/prisma/schema.prisma`) — six models, all owned by a single user:

- `User` — email, passwordHash, googleId, name, `currency` (one currency per account),
  emailVerified, verificationCode(+expiry), resetTokenHash(+expiry),
  failedLoginAttempts, lockedUntil, createdAt
- `Account` — name (unique per user), type (`CASH`/`BANK`/`CARD`/`WALLET`/`SAVINGS`/
  `INVESTMENT`), openingBalance, archived. Balance = opening balance + transaction movement
- `Transaction` — type (`INCOME`/`EXPENSE`), amount, **free-text `category` string**,
  optional description, date, optional `accountId`, optional `transferGroupId` (both legs
  of a transfer share it; transfers are excluded from income/expense/budget/report totals).
  Indexed on `(userId, date)`, `(userId, category)`, `(userId, accountId)`,
  `(userId, transferGroupId)`
- `Budget` — category + limitAmount + month + year, unique per `(user, category, month, year)`
- `SavingsGoal` — name, targetAmount, currentAmount, targetDate
- `CategoryRule` — "description contains `match` → `category`", optional type filter,
  priority. Used on import and to re-categorise history

**API surface** (`server/src/routes/`):

| Route | Endpoints |
|---|---|
| `auth.js` | signup, login, verify-email, resend-code, forgot-password, reset-password, google, `GET/PATCH/DELETE /me` |
| `accounts.js` | list (with balances + total), create, update, delete, `/transfer` |
| `transactions.js` | list, `/export` (CSV), create, update, delete |
| `imports.js` | `POST /` — import parsed CSV rows, with `dryRun` preview and duplicate flagging |
| `rules.js` | list, create, update, delete, `/apply` (re-run rules over history) |
| `budgets.js` | list, create, delete |
| `goals.js` | list, create, update, contribute, delete |
| `reports.js` | summary, by-category, trend |

**Client pages** (`client/src/pages/`): Landing, Dashboard, Accounts, Transactions, Import
(column mapper + rules), Budgets, Goals, Reports, Settings, Login, Signup, VerifyEmail,
ForgotPassword, ResetPassword, NotFound. CSV parsing and column guessing run in the
browser (`client/src/csv.js`).

**Categories are hardcoded in two places** and must stay in sync:
`client/src/categories.js` and `server/src/lib/categories.js`.

**Auth reality check:** a single 30-day JWT (`expiresIn: "30d"`), bcrypt hashes, Google
Sign-In, emailed verification codes, and emailed password reset (hashed token, 30-minute
expiry). Logins lock for 15 minutes after 8 failed attempts (durable, stored on the user),
and auth endpoints have a best-effort in-memory per-IP rate limit. Baseline security
headers (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, HSTS) are set by hand in
`server/src/index.js`. Still missing: 2FA, token revocation/session list, refresh tokens,
and a Content-Security-Policy.

**Hosting:** Vercel free tier (client + API as a serverless function) + Neon PostgreSQL.
Deploys are automatic from `main`.

**Structural limits that cap the product:**

1. ~~No `Account` entity~~ — accounts, balances and transfers now exist, but there is no
   net worth view (liabilities aren't modelled) and no reconciliation.
2. `Transaction.category` is a string, and the list of valid categories is a constant in
   the bundle — so users cannot add/rename categories. `CategoryRule.category` is also a
   plain string, so rules can only target the hardcoded list.
3. One currency per user; no per-transaction currency or FX rates.
4. No merchant/counterparty entity — `description` is unstructured text.
5. No tags, notes, attachments, or split transactions.

---

## 2. Competitive benchmark

| Capability | YNAB / Monarch / Copilot / PocketSmith | KoboPath today |
|---|---|---|
| Automatic bank import | Core feature everywhere | ❌ none |
| Statement import (CSV/OFX/PDF) | Table stakes | ⚠️ CSV only |
| Multiple accounts + balances | First-class | ✅ accounts, balances, transfers |
| Net worth / assets / liabilities | Yes (Monarch's pitch) | ✅ |
| Budget method depth | Envelopes, rollover, targets, safe-to-spend | ❌ flat monthly limits |
| Debt / loan payoff planner | YNAB, PocketSmith | ❌ |
| Recurring + subscription detection | Yes, all | ✅ detection + upcoming view (no reminders yet) |
| Forecasting / what-if | PocketSmith's edge | ❌ |
| Custom categories + rules | User-editable | ✅ editable categories + keyword rules |
| Shared / household budget | Paid tier everywhere | ❌ single user |
| Mobile capture (share sheet, offline, quick add) | Native apps | ⚠️ PWA, online-only |
| Notifications (bill due, weekly digest) | Yes | ❌ |
| Insights / AI categorisation | Monarch, Copilot | ❌ |
| Password reset | Mandatory | ✅ |
| 2FA, session revoke, login throttling | Standard | ⚠️ throttling + lockout only |
| Privacy policy / terms | Required (NDPR, app stores) | ✅ |
| Multi-currency transactions + FX | Yes | ⚠️ one currency per user |
| Data export / portability | Yes | ✅ full JSON export + transactions CSV |

**Positioning.** KoboPath is now a tracker with real-data ingestion via CSV import and
multi-account balances. In this category, charts and polish do not differentiate —
**ingestion, budgeting method, and retention loops** do. Ingestion has started; budgeting
method and retention loops are still missing.

**The wedge.** Bank aggregation (Mono, Okra, Plaid) is paid, vendor-dependent, and carries
data-protection obligations. Meanwhile **every Nigerian bank exports CSV/PDF statements
for free**. That makes statement import the highest-leverage, zero-infrastructure feature
available: it makes KoboPath usable with real data, sets up accounts and net worth, and
unlocks rules-based categorisation — none of which requires a partner.

---

## 3. Gap analysis

### A. Data ingestion (biggest gap)

- ✅ CSV import with column mapper, preview, and duplicate detection (same day + type +
  amount + description) has shipped.
- ✅ Keyword categorisation rules, applied on import and re-runnable over history.
- No OFX/QFX or PDF statement import.
- ✅ Recurring/subscription detection with next due dates. No reminders yet (see 5.1).
- No merchant normalisation — "POS PURCHASE GTB 4471 LAGOS" stays that way forever.
- No receipt/attachment capture.
- No aggregation/feeds (Mono/Okra) `⛔ gated`.

### B. Data model (blocks many downstream features)

- ✅ `Account` + transfers shipped. Still missing: net worth (liabilities), account-level
  reports, reconciliation.
- **Category as string + constant list** → no user categories, no category metadata
  (icon/colour/type), no renames, no budget for a custom category.
- No merchant/counterparty, no tags, no notes, no attachments, no split transactions.
- One currency per user, no FX → international/multi-currency users can't be served.

### C. Budgeting & planning depth

- Monthly limits only: no rollover, no envelopes/zero-based, no weekly budgets, no
  category groups, no targets-by-date, no sinking funds.
- No "safe to spend / left to budget" figure — the number users actually want.
- No debt tracking or payoff planner (snowball/avalanche).
- Goals don't link to a category, an account, or auto-contributions, and can't be funded
  from surplus.
- No bills/subscriptions tracker, no upcoming-payments view.

### D. Insight & reporting

- Only three report endpoints (summary, by-category, trend).
- Missing: cash-flow statement, month-over-month and year-over-year comparisons, savings
  rate, income sources, merchant breakdown, budget-vs-actual history, tax-ready export.
- No anomaly detection ("Transport is 40% above your 6-month average").
- No forecasting or what-if scenarios.
- No natural-language querying.

### E. Retention & mobile

- No notifications of any kind (bill due, weekly digest, goal milestone).
- No offline support and no quick-add; the PWA is a website in a shell.
- No share-sheet capture or widgets `⛔ gated` (needs native or platform integration).
- No onboarding: a new user lands on an empty dashboard with no path to first value
  (sample data, guided first transaction, import prompt).

### F. Collaboration

- Single user per account. No household/shared budgets, no roles, no invite flow.
  This is a paid feature at every international competitor.

### G. Trust, security & compliance

- ✅ Password reset, per-account lockout, per-IP rate limiting and baseline security
  headers have shipped.
- No 2FA/TOTP, no session list, no token revocation, no refresh tokens, no CSP.
- ✅ Privacy policy and terms of service pages exist (`/privacy`, `/terms`). No cookie
  notice is needed: the app sets no tracking cookies.
- No audit logging, no documented backup/retention policy.
- No error monitoring (e.g. Sentry) and no product analytics — we are flying blind on
  where users drop off.

### H. Growth & monetisation

- No paid tier, no billing, no usage limits — nothing to fund the product.
- No referral/sharing loop, no email lifecycle (only transactional verification mail).

### I. Engineering & operations

- Single large JS bundle (~735 kB at the last measurement; not re-measured since import,
  accounts and the landing page were added) with no code splitting — a real mobile
  performance cost.
- No automated tests of any kind, and no CI beyond "deploy from main". Finance code
  deserves regression tests around money maths and auth.
- No staging environment; changes go straight to production.

---

## 4. Roadmap

> **Priority order now (November 2026):** the biggest weakness is effort: people won't
> import statements every month. So the order is
> 1. **1.8 Bank alerts** and **1.10 Share an SMS** (shipped): one tap per alert; Gmail forwarding is an advanced option.
> 1b. **1.11 Android app that reads bank SMS** (shipped as a direct download; Play Store later): zero taps.
> 2. **3.1 Safe-to-spend** (shipped): the one number people check daily.
> 3. **0.5 Dependency security updates** (shipped; Prisma 7 later for the CLI-only advisories).
> 4. **1.4 PDF statements** (shipped), **1.9 WhatsApp logging**, then **7.1 bank connections (Mono/Okra)** once there are users to justify the cost.

### Phase 0 — Must fix before public launch

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 0.1 ✅ | **Password reset** (forgot/reset via emailed token) — *shipped `b4a45f7`* | Users with a forgotten password could not recover; blocked any real launch | `server/src/routes/auth.js`, `server/src/lib/mailer.js`, `client/src/pages/Login.jsx`, new `ResetPassword.jsx` | A user can request a reset, receive a short-lived link, set a new password, and log in; old token still valid until expiry | **M** |
| 0.2 ✅ | **Login throttling** + security headers — *shipped `b4a45f7` (lockout + headers set by hand, no `helmet`)* | Basic brute-force protection | `server/src/index.js`, auth routes | Repeated failed logins are rate-limited per IP/email; `helmet`-style headers present | **S** |
| 0.3 ✅ | **Privacy policy + terms** pages — *shipped: `/privacy` and `/terms`, linked from the landing footer, sign-up and Settings* | Required by NDPR and app stores | `client/src/pages/`, footer/nav links | Both pages reachable, linked from auth screens and Settings | **S** |
| 0.4 ✅ | **Full account export** (JSON) alongside the CSV — *shipped: `GET /api/auth/me/export`, Settings → Your data → Download all data* | Portability = trust | `server/src/routes/auth.js` | One action downloads transactions, budgets, goals and profile as JSON | **S** |
| 0.5 ✅ | **Dependency security updates** — *shipped: client clean (axios, follow-redirects, react-router); server: express deps, zod 4 (with plain-English error messages), nodemailer 10, google-auth-library 11. Left: advisories inside the Prisma CLI's config loader (build time only), fixed by moving to Prisma 7* | `npm audit` flags high-severity advisories in `axios` (and its `follow-redirects`) and `react-router` in the client | `client/package.json` | `npm audit --omit=dev` clean on client and server; app smoke-tested after upgrading | **S** |

### Phase 1 — Data ingestion: statement import ⭐ *the wedge*

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 1.1 ✅ | **CSV import** with column mapper — *shipped `38b531f`* | Turns the app into something usable with real bank data; no vendor needed | `server/src/routes/imports.js`, `client/src/pages/Import.jsx`, `client/src/csv.js` | User uploads a CSV, maps date/amount/description/type columns, previews the parsed rows, and confirms | **L** |
| 1.2 ✅ | **Duplicate detection** — *shipped `38b531f`* | Prevents double-counting on re-import | import route | Rows matching an existing transaction (same date + amount + normalised description) are flagged and skipped by default; the count is reported | **M** |
| 1.3 ✅ | **Auto-categorisation rules** — *shipped `38b531f` (keyword match; managed on the Import page)* | Removes the biggest manual chore; foundation for everything later | `server/src/routes/`, client rules UI | User defines "if description contains X → category Y"; rules run on import with a visible match count and can be edited/deleted | **M** |
| 1.4 ✅ | **PDF statement parsing** — *shipped: text-based PDF statements are read in the browser (pdf.js, loaded only when needed). The table is rebuilt from text positions: columns from the heading row, wrapped narrations rejoined, repeated headings and page footers dropped. Password-protected PDFs ask for the password (used on the device only); scanned PDFs get a clear message* | Many Nigerian banks only offer PDF; it's the most-asked-for format after Excel | `client/src/pdfStatement.js` | Text-based PDF statements parse into the same preview flow as CSV | **L** |
| 1.6 ✅ | **Excel statement import** — *shipped: `.xlsx` (read-excel-file, lazy-loaded), HTML-table `.xls` and Excel 2003 XML `.xls`; account-details lines above the headings are skipped; totals rows ignored. Legacy binary `.xls` gets a "re-save as .xlsx/CSV" message* | Banks send Excel more often than CSV | `client/src/spreadsheet.js`, `client/src/csv.js`, Import page | Upload a bank's Excel download and get the same preview → import flow as CSV | **M** |
| 1.8 ✅ | **Bank alerts: forward or paste, no statements needed** ⭐ — *shipped: private forwarding address per user (inbound email service, Postmark by default), Gmail setup guide with the confirmation code shown in the app, rule-based reader for Nigerian bank/wallet alerts with AI fallback, paste box for SMS, alert log, duplicates matched against statement imports* | Importing statements every month is too much effort; alerts already arrive for every transaction | `server/src/lib/alerts.js`, `alertImport.js`, `routes/alerts.js`, `client/src/pages/Alerts.jsx` | Forward once; every debit/credit alert becomes a categorised transaction within a minute | **L** |
| 1.10 ✅ | **Share a bank SMS to KoboPath** ⭐ — *shipped: installable app (PNG icons, service worker) with a Web Share Target; long-press a bank SMS → Share → KoboPath adds it in one tap, with Undo. Logged-out shares are kept through login. Android only (iPhone can paste)* | Non-technical users won't set up Gmail forwarding; everyone can share a message | `client/public/manifest.webmanifest`, `sw.js`, `client/src/pages/Share.jsx` | One tap per alert, no settings | **M** |
| 1.11 ✅ | **Android app that reads bank SMS automatically** — *shipped for direct install (no Play Store): a small native app (`android/`) that adds bank SMS as they arrive and can add the last 30 days; built by GitHub Actions and downloaded from the Bank alerts page. Connected with an SMS-only key from "Connect the app". Play Store listing later* | True zero effort: allow once, every bank SMS is recorded | `android/`, `POST /api/inbound/sms` | Install, connect, allow; alerts appear with no taps | **L** `Play Store: ⛔ Google Play developer account ($25 one-time) + review` |
| 1.9 | **WhatsApp logging** — send "spent 4500 on suya" to a KoboPath number | Covers cash, which no bank sees | WhatsApp Business API, new webhook | A message becomes a transaction, with a reply confirming it | **M** `⛔ WhatsApp Business account + per-message cost` |
| 1.7 ✅ | **AI import assistant** — *shipped: "Let AI read the columns" and "Sort categories with AI" on Import (Claude Haiku 5.5 by default, `AI_MODEL` to change), per-row category pickers in the preview; user rules always win; digit runs masked; off for demo users; per-user hourly cap* | Statement layouts vary per bank; the column guesser and keyword rules can't cover them all | new server endpoint calling an LLM, Import page | For a file the heuristics can't map confidently, the assistant proposes the header row, column mapping and a category for each row; the user still reviews the preview before anything is saved. Only the rows being imported are sent, never the whole account | **L** `⛔ LLM token cost + privacy notice update` |
| 1.5 ✅ | **Recurring detection + bills view** — *shipped: detection computed from history (`lib/recurring.js`), `RecurringDecision` stores confirm/dismiss, Recurring page + dashboard "Coming up"* | A top-3 retention feature everywhere; also powers reminders | new `Recurring` model, new page/panel | Recurring charges are detected from history and surfaced with next-due dates; user can confirm/dismiss a suggestion | **L** |

> Dependency note: rules (1.3) shipped against the hardcoded category list. Once 2.2 (DB
> categories) lands, `CategoryRule.category` should become a foreign key to `Category`.
> Import order from here: 1.4 (PDF), then 1.7 (AI assistant for the layouts heuristics miss).

### Phase 2 — Data model: accounts, categories, merchants

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 2.1 ✅ | **`Account` entity** (cash/bank/card/savings) + `accountId` on transactions | Unblocks balances, net worth, reconciliation, per-account reports | `schema.prisma`, transactions/budgets/reports routes, client forms + filters | A user can create accounts, attribute every transaction to one, and see a per-account balance — *shipped `43a7a49`* | **L** |
| 2.1b ✅ | **Transfers** between own accounts | Without this, account balances and reports are wrong | `Transaction` (transfer pair or `type: TRANSFER`) | Moving money between own accounts creates linked entries excluded from income/expense totals — *shipped `43a7a49` via `transferGroupId`* | **M** |
| 2.2 ✅ | **DB-backed categories** — *shipped: `Category` model + `/api/categories`, Categories page. Records still reference categories by name; renames cascade in one transaction instead of a foreign-key migration* | Removes the duplicated constant; enables user categories, metadata, rules and budgets | new `Category` model + migration, replace both `categories.js` files, all pages | Users can add, rename, recolour and archive categories; existing string categories are migrated; nothing breaks | **L** |
| 2.3 ✅ | **Merchant normalisation** — *shipped: a clean payee name from each narration (bank codes, references, masked numbers and "TRANSFER TO … Moniepoint MFB" removed; DStv, MTN, Bolt, Shoprite… written properly), shown in Transactions, Dashboard and Bank alerts, in the CSV export and to the assistant; descriptions are never changed* | Clean reports and reliable rules | `Transaction.merchant`, a normaliser | Similar descriptions collapse to one merchant name in reports and rules | **M** |
| 2.4 | **Multi-currency transactions + FX** | International comparability | `Transaction.currency`, rate table/cache | Each transaction stores its currency and a rate; reports convert to the user's display currency | **L** `⛔ needs an FX rate source` |

### Phase 2b — Accounts & net worth become a feature

| # | Item | Why | Effort |
|---|---|---|---|
| 2b.1 ✅ | **Net worth page** — assets/liabilities, balances over time — *shipped: `GET /api/reports/net-worth`, Net worth page, `LOAN` account type* | Monarch's headline feature; the reason people stay. The Accounts page already shows a total balance; liabilities (loans, credit cards owed) and history are what's missing | **L** |
| 2b.2 | **Reconciliation** — mark an account balance as correct (transfers already shipped in 2.1b) | Trust in the numbers | **M** |

### Phase 3 — Budgeting & planning depth

| # | Item | Why | Effort |
|---|---|---|---|
| 3.1 ✅ | **Safe-to-spend** on the dashboard — *shipped: money in everyday accounts (cash, bank, wallet) minus recurring bills due before the next detected income (or month end), shown per day with a breakdown; the money assistant uses the same figure* | The single number users want daily | **S** |
| 3.2 | **Budget rollover + category groups + weekly mode** | Where YNAB-style method depth starts | **L** |
| 3.3 | **Budget-vs-actual history** (past months) | Turns budgets into feedback instead of a static page | **M** |
| 3.4 | **Debt tracking + payoff planner** (snowball/avalanche) | Distinct feature; high intent | **L** |
| 3.4b | **Sinking funds / targets by date** | Where YNAB users actually live | **M** |
| 3.5 | **Goal upgrades**: link goals to a category/account, auto-contribute, milestone notifications | Makes goals actionable, not decorative | **M** |

### Phase 4 — Insight & reporting

| # | Item | Why | Effort |
|---|---|---|---|
| 4.1 | **Reporting expansion** — cash flow, MoM/YoY, savings rate, income sources, merchant breakdown, budget-vs-actual | Reports are the reason users return monthly | **L** |
| 4.2 ✅ | **Insight banners** — *shipped: up to 4 dashboard notes from the person's own numbers (no AI): over/near budget, monthly bills due in 2 days, category spending well above or below the usual for this point in the month (last 3 months), an unusually big payment this week, money in; each can be dismissed* | Feels intelligent at zero cost | **M** |
| 4.3 | **Forecasting / what-if** — projected month-end and cash-flow calendar | PocketSmith's differentiator | **L** |
| 4.4 | **Tax-ready export** — categorised annual statement | Practical value, especially for freelancers | **S** |

### Phase 4b — Onboarding & activation

| # | Item | Why | Effort |
|---|---|---|---|
| 4b.1 | **Guided onboarding** — currency, first account, sample-data option, first transaction | A new user currently lands on an empty dashboard | **M** |
| 4b.2 | **Import prompt on empty state** — "bring your bank statement" | Now that import exists (1.1), make it the default first action | **S** |
| 4b.3 | **Empty-state CTAs everywhere** (largely done in the polish pass) | — | **S** |

### Phase 5 — Retention & mobile

| # | Item | Why | Effort |
|---|---|---|---|
| 5.1 | **Email lifecycle** — weekly digest, bill-due reminders, goal milestones, monthly review | Cheapest retention loop available; mailer already exists | **M** |
| 5.2 | **PWA offline + install prompt + quick add** | Finance apps are used on the go; current PWA is a website in a shell | **L** |
| 5.3 | **Notification preferences** | Avoid unsubscribes | **S** |
| 5.4 | **Native app** (share-sheet capture, widgets, push) | The real mobile gap | **XL** `⛔ needs store accounts` |

### Phase 6 — Collaboration & monetisation

| # | Item | Why | Effort |
|---|---|---|---|
| 6.1 | **Household/shared budgets** — invite flow, roles, shared subscriptions | Paid at every competitor | **XL** |
| 6.2 | **Pricing & billing** — free tier + premium (import, shared, forecast, advanced reports) | Nothing funds the product today | **L** `⛔ billing vendor + pricing decisions` |
| 6.3 | **Referral loop** | Growth | **M** |

### Phase 7 — Aggregation & intelligence `⛔ gated`

| # | Item | Why | Effort |
|---|---|---|---|
| 7.1 | **Bank aggregation** via Mono/Okra (NG) or Plaid (intl) | Automatic ingestion — the category standard | **XL** `⛔ per-connection fees + data-protection compliance` |
| 7.2 | **AI categorisation & NL search** | Monarch/Copilot territory. Overlaps with 1.7: one AI service can power both | **L** `⛔ token cost; a rules engine covers ~80% free` |
| 7.3 ✅ | *shipped: floating "Ask KoboPath" chat on every page (Claude Opus 5.5, `AI_CHAT_MODEL` to change) that answers from read-only, user-scoped lookup tools; off in the demo; shares the AI hourly cap* — **AI money assistant (chat)** — ask "how much did I spend on food last month?", "can I afford a ₦300k phone in March?", "why is my balance lower than usual?" | Turns reports into answers; strong retention and a natural premium feature | **XL** `⛔ token cost, privacy notice update, guardrails (it explains your data, it doesn't give regulated financial advice)` |

---

## 5. Deliberately not doing (for now)

- **A visual redesign.** The current design system is consistent and passes accessibility;
  churn there has no competitive payoff.
- **Native apps before Phase 5.** A native app on top of weak ingestion just moves the
  problem.
- **Investments/crypto portfolio tracking.** Different dataset, different user, heavy
  market-data dependency. Revisit after net worth exists (2b.1).
- **Credit score / lending products.** Regulatory and partnership-heavy; out of scope.
- **A server-side `groupBy` rewrite of the transactions summary and server-side CSV
  filenames.** Considered and dropped during the polish pass — no user-visible gain.
- **Transaction-column sorting.** The list API does not support it; would need a server
  change for little benefit.

## 6. Cost & compliance gates

| Gate | What it needs | Blocks |
|---|---|---|
| Bank aggregation vendor | Per-connection fees, NDPR/data-protection review, vendor contract | 7.1 |
| Push notifications at scale | Paid service or native platform | 5.4 |
| App store presence | Apple/Google developer accounts, privacy policy + terms | 5.4 |
| FX rates | An API key (some free tiers exist) | 2.4 |
| LLM insights | Token budget | 7.2 |
| Billing | Payment provider (Paystack/Stripe), tax handling | 6.2 |

Everything in Phases 0–5 except 2.4/5.4 is buildable **on the current free Vercel + Neon
stack with no new vendors**.

## 7. Metrics that matter

Nothing is instrumented today. Before optimising anything, add (privacy-respecting)
product analytics and define:

1. **Activation** — % of new users who record or import ≥ 10 transactions in week 1.
2. **Import success rate** — % of uploaded statements that complete mapping + confirm.
3. **Categorisation automation** — % of imported rows matched by a rule (no manual edit).
4. **Habit** — weekly active / monthly active; sessions per week.
5. **Retention** — D30 return rate; digests opened.
6. **Method depth** — % of users with ≥ 1 budget and ≥ 1 goal.
7. **Conversion** — free → paid, once 6.2 exists.

## 8. Risks & open questions

- **Aggregation cost vs. free positioning.** If kept free forever, the only revenue is
  premium — which must then be genuinely valuable (shared budgets, forecast). Decide the
  model before building 6.2.
- **Statement formats vary wildly** per Nigerian bank. Budget real time for a
  format-feedback loop, or the importer will fail on real files. A "report this file"
  path is worth building early.
- **Data-protection exposure** grows sharply with aggregation (7.1) — get advice before
  storing bank credentials/feeds, not after.
- **Secrets hygiene.** Credentials have previously been pasted into chat logs; rotate the
  Neon password and Gmail app password, and keep them only in gitignored `.env` + Vercel
  sensitive env.
- **No tests + direct-to-prod deploys** is the biggest engineering risk for money maths.
  Add a small regression suite around transactions, budgets and auth in Phase 0.
- **Category split-brain.** Categories live in two hardcoded constants today, and rules
  (`CategoryRule.category`) and budgets now also store category names as strings — every
  feature added deepens the migration. Prioritise 2.2.
- **Rate limiting is per-instance.** The in-memory limiter in `server/src/lib/rateLimit.js`
  doesn't share state across serverless instances; the durable per-account lockout is what
  actually stops targeted guessing. A shared store (e.g. Upstash/Redis) would fix it but is
  a new vendor.

## 9. Appendix — current reference

**Enums / models:** `TransactionType(INCOME, EXPENSE)`, `AccountType(CASH, BANK, CARD,
WALLET, SAVINGS, INVESTMENT)`, `User`, `Account`, `Transaction`, `Budget`, `SavingsGoal`,
`CategoryRule`.

**Categories (duplicated constants):** `client/src/categories.js`,
`server/src/lib/categories.js` — Salary, Freelance, Investment, Food, Transport, Rent,
Bills, Entertainment, Shopping, Health, Education, Savings, Other.

**Key routes:** `server/src/routes/{auth,accounts,transactions,imports,rules,budgets,goals,reports}.js`;
shared server helpers in `server/src/lib/` (`categorize.js`, `rateLimit.js`, `mailer.js`);
client pages in `client/src/pages/`; shared primitives in `client/src/components/`
(`Modal`, `ConfirmDialog`, `Banner`, `Toast`).

**Styling:** design tokens in `client/src/index.css`; component/layout rules in
`client/src/App.css`. Reuse these rather than introducing new patterns.

**Deploy:** push to `main` → both Vercel projects rebuild. Client env vars are inlined at
build time, so the client must be redeployed after any `VITE_*` change.
