# KoboPath — Product & Technical Roadmap

**Purpose.** This is the working roadmap for turning KoboPath from a polished manual
tracker into a product that can compete in the international personal-finance category.
It records where we are, what is missing, what is deliberately out of scope, and the
order things should be built in.

**How to use it.** Each phase below is independently shippable. Pick the next item, ship
it, then update this file. Anything marked `⛔ gated` needs money, a vendor, or legal
review before it can start.

**Current state snapshot.** Verified against the code at commit `e92bb9e`
(accessibility + UX polish pass shipped).

| Legend | Meaning |
|---|---|
| **S** | ≤ 1 day |
| **M** | 2–4 days |
| **L** | 1–2 weeks |
| **XL** | multi-week / needs design + iteration |
| `⛔ gated` | needs paid infra, a vendor contract, or compliance work |

---

## 1. Snapshot of what exists today

**Data model** (`server/prisma/schema.prisma`) — four models, all owned by a single user:

- `User` — email, passwordHash, googleId, name, `currency` (one currency per account),
  emailVerified, verificationCode(+expiry), createdAt
- `Transaction` — type (`INCOME`/`EXPENSE`), amount, **free-text `category` string**,
  optional description, date. Indexed on `(userId, date)` and `(userId, category)`
- `Budget` — category + limitAmount + month + year, unique per `(user, category, month, year)`
- `SavingsGoal` — name, targetAmount, currentAmount, targetDate

**API surface** (`server/src/routes/`):

| Route | Endpoints |
|---|---|
| `auth.js` | signup, login, verify-email, resend-code, google, `GET/PATCH/DELETE /me` |
| `transactions.js` | list, `/export` (CSV), create, update, delete |
| `budgets.js` | list, create, delete |
| `goals.js` | list, create, update, contribute, delete |
| `reports.js` | summary, by-category, trend |

**Client pages** (`client/src/pages/`): Dashboard, Transactions, Budgets, Goals, Reports,
Settings, Login, Signup, VerifyEmail, NotFound.

**Categories are hardcoded in two places** and must stay in sync:
`client/src/categories.js` and `server/src/lib/categories.js`.

**Auth reality check:** a single 30-day JWT (`expiresIn: "30d"`), bcrypt hashes, Google
Sign-In, emailed verification codes. There is **no password reset**, no 2FA, no token
revocation, no login throttling, and no `helmet`/security headers.

**Hosting:** Vercel free tier (client + API as a serverless function) + Neon PostgreSQL.
Deploys are automatic from `main`.

**Structural limits that cap the product:**

1. No `Account` entity at all — so no balances, no reconciliation, no net worth.
2. `Transaction.category` is a string, and the list of valid categories is a constant in
   the bundle — so users cannot add/rename categories, and rules/imports cannot target
   a persisted category.
3. One currency per user; no per-transaction currency or FX rates.
4. No merchant/counterparty entity — `description` is unstructured text.
5. No transfers, tags, notes, attachments, or split transactions.

---

## 2. Competitive benchmark

| Capability | YNAB / Monarch / Copilot / PocketSmith | KoboPath today |
|---|---|---|
| Automatic bank import | Core feature everywhere | ❌ none |
| Statement import (CSV/OFX/PDF) | Table stakes | ❌ none |
| Multiple accounts + balances | First-class | ❌ no schema |
| Net worth / assets / liabilities | Yes (Monarch's pitch) | ❌ |
| Budget method depth | Envelopes, rollover, targets, safe-to-spend | ❌ flat monthly limits |
| Debt / loan payoff planner | YNAB, PocketSmith | ❌ |
| Recurring + subscription detection | Yes, all | ❌ |
| Forecasting / what-if | PocketSmith's edge | ❌ |
| Custom categories + rules | User-editable | ❌ hardcoded constant |
| Shared / household budget | Paid tier everywhere | ❌ single user |
| Mobile capture (share sheet, offline, quick add) | Native apps | ⚠️ PWA, online-only |
| Notifications (bill due, weekly digest) | Yes | ❌ |
| Insights / AI categorisation | Monarch, Copilot | ❌ |
| Password reset | Mandatory | ❌ **users are unrecoverable** |
| 2FA, session revoke, login throttling | Standard | ❌ |
| Privacy policy / terms | Required (NDPR, app stores) | ❌ |
| Multi-currency transactions + FX | Yes | ⚠️ one currency per user |
| Data export / portability | Yes | ⚠️ transactions CSV only |

**Positioning.** KoboPath is currently a manual expense tracker with excellent UI. In this
category, charts and polish do not differentiate — **ingestion, budgeting method, and
retention loops** do. Two of those three are missing entirely.

**The wedge.** Bank aggregation (Mono, Okra, Plaid) is paid, vendor-dependent, and carries
data-protection obligations. Meanwhile **every Nigerian bank exports CSV/PDF statements
for free**. That makes statement import the highest-leverage, zero-infrastructure feature
available: it makes KoboPath usable with real data, sets up accounts and net worth, and
unlocks rules-based categorisation — none of which requires a partner.

---

## 3. Gap analysis

### A. Data ingestion (biggest gap)

- No import of any kind (CSV, OFX/QFX, PDF statements).
- No duplicate detection, so re-importing a statement would corrupt totals.
- No recurring/subscription detection, and no bill calendar.
- No merchant normalisation — "POS PURCHASE GTB 4471 LAGOS" stays that way forever.
- No auto-categorisation rules; each row is categorised by hand.
- No receipt/attachment capture.
- No aggregation/feeds (Mono/Okra) `⛔ gated`.

### B. Data model (blocks many downstream features)

- **No `Account`** → no balances, no net worth, no account-level reports, no reconciliation.
- **Category as string + constant list** → no user categories, no category metadata
  (icon/colour/type), no rules, no renames, no budget for a custom category.
- No merchant/counterparty. No transfers (moving money between own accounts would double
  count), no tags, no notes, no attachments, no split transactions.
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

- **No password reset flow** — a user with a forgotten password cannot recover.
- No 2FA/TOTP, no session list, no token revocation, no refresh tokens.
- No login throttling or brute-force protection.
- No privacy policy, terms of service, or cookie notice (NDPR expects a privacy notice;
  app stores require both).
- No security headers, no audit logging, no documented backup/retention policy.
- No error monitoring (e.g. Sentry) and no product analytics — we are flying blind on
  where users drop off.

### H. Growth & monetisation

- No paid tier, no billing, no usage limits — nothing to fund the product.
- No referral/sharing loop, no email lifecycle (only transactional verification mail).

### I. Engineering & operations

- Single ~735 kB JS chunk (no code splitting) — a real mobile performance cost.
- No automated tests of any kind, and no CI beyond "deploy from main". Finance code
  deserves regression tests around money maths and auth.
- No staging environment; changes go straight to production.

---

## 4. Roadmap

### Phase 0 — Must fix before public launch

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 0.1 | **Password reset** (forgot/reset via emailed token) | Users are permanently locked out today; blocks any real launch | `server/src/routes/auth.js`, `server/src/lib/mailer.js`, `client/src/pages/Login.jsx`, new `ResetPassword.jsx` | A user can request a reset, receive a short-lived link, set a new password, and log in; old token still valid until expiry | **M** |
| 0.2 | **Login throttling** + security headers | Basic brute-force protection | `server/src/index.js`, auth routes | Repeated failed logins are rate-limited per IP/email; `helmet`-style headers present | **S** |
| 0.3 | **Privacy policy + terms** pages | Required by NDPR and app stores | `client/src/pages/`, footer/nav links | Both pages reachable, linked from auth screens and Settings | **S** |
| 0.4 | **Full account export** (JSON) alongside the CSV | Portability = trust | `server/src/routes/auth.js` | One action downloads transactions, budgets, goals and profile as JSON | **S** |

### Phase 1 — Data ingestion: statement import ⭐ *the wedge*

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 1.1 | **CSV import** with column mapper | Turns the app into something usable with real bank data; no vendor needed | new `server/src/routes/import.js`, new `client/src/pages/Import.jsx` | User uploads a CSV, maps date/amount/description/type columns, previews the parsed rows, and confirms | **L** |
| 1.2 | **Duplicate detection** | Prevents double-counting on re-import | import route | Rows matching an existing transaction (same date + amount + normalised description) are flagged and skipped by default; the count is reported | **M** |
| 1.3 | **Auto-categorisation rules** | Removes the biggest manual chore; foundation for everything later | `server/src/routes/`, client rules UI | User defines "if description contains X → category Y"; rules run on import with a visible match count and can be edited/deleted | **M** |
| 1.4 | **PDF statement parsing** | Many Nigerian banks only offer PDF | import route | Text-based PDF statements parse into the same preview flow as CSV, with a clear error for scanned/image PDFs | **L** |
| 1.5 | **Recurring detection + bills view** | A top-3 retention feature everywhere; also powers reminders | new `Recurring` model, new page/panel | Recurring charges are detected from history and surfaced with next-due dates; user can confirm/dismiss a suggestion | **L** |

> Dependency note: 1.3 is much stronger once Phase 2.2 (DB categories) lands. Ship 1.1/1.2
> first; they are valuable on their own.

### Phase 2 — Data model: accounts, categories, merchants

| # | Item | Why | Touchpoints | Acceptance criteria | Effort |
|---|---|---|---|---|---|
| 2.1 | **`Account` entity** (cash/bank/card/savings) + `accountId` on transactions | Unblocks balances, net worth, reconciliation, per-account reports | `schema.prisma`, transactions/budgets/reports routes, client forms + filters | A user can create accounts, attribute every transaction to one, and see a per-account balance | **L** |
| 1.1⇒ | **Transfers** between own accounts | Without this, account balances and reports are wrong | `Transaction` (transfer pair or `type: TRANSFER`) | Moving money between own accounts creates linked entries excluded from income/expense totals | **M** |
| 2.2 | **DB-backed categories** | Removes the duplicated constant; enables user categories, metadata, rules and budgets | new `Category` model + migration, replace both `categories.js` files, all pages | Users can add, rename, recolour and archive categories; existing string categories are migrated; nothing breaks | **L** |
| 2.3 | **Merchant normalisation** | Clean reports and reliable rules | `Transaction.merchant`, a normaliser | Similar descriptions collapse to one merchant name in reports and rules | **M** |
| 2.4 | **Multi-currency transactions + FX** | International comparability | `Transaction.currency`, rate table/cache | Each transaction stores its currency and a rate; reports convert to the user's display currency | **L** `⛔ needs an FX rate source` |

### Phase 2b — Accounts & net worth become a feature

| # | Item | Why | Effort |
|---|---|---|---|
| 2b.1 | **Net worth page** — assets/liabilities, balances over time | Monarch's headline feature; the reason people stay | **L** |
| 2b.2 | **Transfers view / reconciliation** — mark an account balance as correct | Trust in the numbers | **M** |

### Phase 3 — Budgeting & planning depth

| # | Item | Why | Effort |
|---|---|---|---|
| 3.1 | **Safe-to-spend / left-to-budget** on the dashboard | The single number users want daily | **S** |
| 3.2 | **Budget rollover + category groups + weekly mode** | Where YNAB-style method depth starts | **L** |
| 3.3 | **Budget-vs-actual history** (past months) | Turns budgets into feedback instead of a static page | **M** |
| 3.4 | **Debt tracking + payoff planner** (snowball/avalanche) | Distinct feature; high intent | **L** |
| 3.4b | **Sinking funds / targets by date** | Where YNAB users actually live | **M** |
| 3.3b | **Goal upgrades**: link goals to a category/account, auto-contribute, milestone milestones | Makes goals actionable, not decorative | **M** |

### Phase 4 — Insight & reporting

| # | Item | Why | Effort |
|---|---|---|---|
| 4.1 | **Reporting expansion** — cash flow, MoM/YoY, savings rate, income sources, merchant breakdown, budget-vs-actual | Reports are the reason users return monthly | **L** |
| 3.3b... | *(see 3.2)* budget-vs-actual history lives here too | | |
| 4.2 | **Insight banners** — deterministic anomaly detection over 6-month averages | Feels intelligent at zero cost | **M** |
| 4.3 | **Forecasting / what-if** — projected month-end and cash-flow calendar | PocketSmith's differentiator | **L** |
| 4.4 | **Tax-ready export** — categorised annual statement | Practical value, especially for freelancers | **S** |

### Phase 4b — Onboarding & activation

| # | Item | Why | Effort |
|---|---|---|---|
| 4b.1 | **Guided onboarding** — currency, first account, sample-data option, first transaction | A new user currently lands on an empty dashboard | **M** |
| 4b.2 | **Import prompt on empty state** — "bring your bank statement" | Makes Phase 1 the default first action | **S** |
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
| 7.2 | **AI categorisation & NL search** | Monarch/Copilot territory | **L** `⛔ token cost; a rules engine covers ~80% free` |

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
- **Category split-brain.** Categories live in two hardcoded constants today; any new
  feature touching categories must not deepen that. Prioritise 2.2.

## 9. Appendix — current reference

**Enums / models:** `TransactionType(INCOME, EXPENSE)`, `User`, `Transaction`, `Budget`,
`SavingsGoal`.

**Categories (duplicated constants):** `client/src/categories.js`,
`server/src/lib/categories.js` — Salary, Freelance, Investment, Food, Transport, Rent,
Bills, Entertainment, Shopping, Health, Education, Savings, Other.

**Key routes:** `server/src/routes/{auth,transactions,budgets,goals,reports}.js`;
client pages in `client/src/pages/`; shared primitives in `client/src/components/`
(`Modal`, `ConfirmDialog`, `Banner`, `Toast`).

**Styling:** design tokens in `client/src/index.css`; component/layout rules in
`client/src/App.css`. Reuse these rather than introducing new patterns.

**Deploy:** push to `main` → both Vercel projects rebuild. Client env vars are inlined at
build time, so the client must be redeployed after any `VITE_*` change.
