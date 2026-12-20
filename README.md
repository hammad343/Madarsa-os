# Madrasa OS

All-in-one management for Pakistani madrasas — fund-separated ledger
(zakat / sadqa / fitrana / tameerat / umoomi + separate masjid funds),
numbered WhatsApp receipts, fees + Hifz tracking, Wifaq forms, payroll,
hostel/mess, donor CRM, committee reports. **Urdu-first, RTL, Hijri dates.**
Pilot: Jamia Qasim-ul-Uloom, Multan. Target price: Rs 1,000–2,000/month.

> **Status: all modules built — green.** `npx tsc --noEmit` clean,
> `npm test` 193/193 across 14 files, `npm run build` passes (86
> routes). Verified 20 Dec 2026 by the integration pass. What is NOT
> verified yet: a live-Postgres smoke run (dev server + real login +
> setup flow) — there is no Postgres on this machine, so that step is
> still open for whoever has a database. See "Known limitations" below.
> This is a portable rebuild of the demo app; the demo itself is untouched.

## The one rule

**Zakat money never mixes.** Not with salaries, not with general spending,
not with construction, not with the masjid — on any path (receipt,
transfer, expense, salary, fee waiver). Every fund movement must pass
through `src/lib/fund-rules.ts`, and no fund may ever go negative.

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript (strict)
- Tailwind CSS 3 + Noto Nastaliq Urdu / Noto Naskh Arabic (`next/font/google`, `display=swap`)
- Drizzle ORM + Postgres 16 (migrations in `drizzle/`)
- PIN auth: bcrypt hashes, server-side sessions (signed httpOnly cookie, 30 days), 5-wrong-PIN → 15-min lockout
- Tests: Vitest — pure-rule tests + a pg-mem test that runs the real migration with no live Postgres

## Local run

```bash
npm install
cp .env.example .env.local   # fill in DATABASE_URL + SESSION_SECRET
docker compose up -d         # Postgres 16 on localhost:5432 (needs Docker; skip if you already have Postgres)
npx drizzle-kit migrate      # or: npm run db:migrate
npm run dev                  # http://localhost:3000
```

First visit shows **first-run setup**: madrasa name + Muhtamim name + a 4–6
digit PIN. Setup creates branch 1, the settings row, the 8 default funds
and the Muhtamim user **in one transaction** — after that, setup is closed
forever and every page needs a PIN login.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build (must pass before pushing) |
| `npm test` | Vitest: fund rules, payroll/attendance maths, pg-mem schema smoke test |
| `npx tsc --noEmit` | Typecheck |
| `npm run db:generate` | Regenerate the migration from the schema |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |

## Environment

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (env-based on deploys — never in the repo) |
| `SESSION_SECRET` | Long random string; peppers session tokens. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

No secrets are committed. `.env.local` is git-ignored. No demo/seed data
is included — the app starts empty; the madrasa's own data goes in after setup.

## Deploy notes

- Any Node host + Postgres works (Vercel/Railway/Hostinger VPS). Set
  `DATABASE_URL` and `SESSION_SECRET` in the host's env, run
  `npx drizzle-kit migrate`, then `npm run build && npm start`.
- `docker-compose.yml` is for local dev / small VPS deploys.
- WhatsApp auto-send and PWA install are **not** built yet — receipts share
  via one-tap wa.me links for now. Do not promise auto-send.

## Module map

| Module | Schema tables | App files | Status |
|---|---|---|---|
| Branches & settings | `branches`, `settings` | `src/db/schema/branches.ts`, `src/lib/setup.ts`, `src/lib/branches.ts`, `src/app/(app)/branches/*`, `src/app/(app)/settings/*`, `src/app/api/branches/*`, `src/app/api/settings/*` | ✅ built (branch create/switch, opening-balance audit, role/PIN management, consolidated report) |
| Auth (PIN + sessions + lockout) | `users`, `sessions` | `src/lib/auth.ts`, `src/app/api/auth/*`, `src/app/login/*`, `src/middleware.ts` | ✅ built |
| First-run setup | — (uses branches/settings/users/funds) | `src/lib/setup.ts`, `src/app/api/setup/*`, `src/app/setup/*` | ✅ built |
| Funds & ledger | `funds`, `ledger_entries`, `receipt_counters` | `src/db/schema/funds.ts`, `src/lib/fund-rules.ts`, `src/lib/ledger.ts`, `src/app/(app)/funds/*`, `src/app/api/funds/*` | ✅ built (balances, entries, transfers with Nazim approval) |
| Receipts | `receipts` | `src/db/schema/receipts.ts`, `src/lib/receipts.ts` (`issueReceiptInTx` — the ONE issuer for donations, fee payments and masjid receipts), `src/app/(app)/receipts/*`, `src/app/api/receipts/*` | ✅ built |
| Donors & pledges | `donors`, `donor_pledges` | `src/db/schema/donors.ts`, `src/lib/donors.ts`, `src/app/(app)/donors/*`, `src/app/api/donors/*` | ✅ built (history, pledges, monthly statement, wa.me share) |
| Students & Hifz | `classes`, `students`, `hifz_entries` | `src/db/schema/students.ts`, `src/lib/students.ts`, `src/lib/hifz.ts`, `src/app/(app)/students/*`, `src/app/(app)/hifz/*`, `src/app/api/students/*`, `src/app/api/hifz/*` | ✅ built (Ustad masking in the service layer) |
| Attendance | `attendance`, `staff_attendance` | `src/db/schema/attendance.ts`, `src/lib/attendance.ts`, `src/lib/calculations.ts`, `src/app/(app)/attendance/*`, `src/app/api/attendance/*` | ✅ built (daily register, "sab hazir", parent wa.me alert, monthly % + <75% flag, Hijri + Gregorian) |
| Fees | `fee_heads`, `fee_bills`, `fee_payments` | `src/db/schema/fees.ts`, `src/lib/fees.ts`, `src/app/(app)/fees/*`, `src/app/api/fees/*` | ✅ built (auto billing, payments via the canonical receipt issuer, zakat waiver — verified 50,000 − 2,000 = 48,000) |
| Staff, payroll & payslips | `staff`, `salary_advances`, `payroll`, `payslips` | `src/db/schema/staff.ts`, `src/lib/payroll.ts`, `src/lib/calculations.ts`, `src/app/(app)/payroll/*`, `src/app/api/payroll/*` | ✅ built (attendance-based salary, advances, payslip — verified net 23,065) |
| Hostel & mess | `hostel_rooms`, `hostel_assignments`, `mess_expenses` | `src/db/schema/hostel.ts`, `src/lib/hostel.ts`, `src/app/(app)/hostel/*`, `src/app/api/hostel/*` | ✅ built (mustahiq-only zakat waiver enforced) |
| Wifaq forms | `wifaq_forms` | `src/db/schema/wifaq.ts`, `src/lib/wifaq.ts`, `src/app/(app)/wifaq/*`, `src/app/api/wifaq/*` | ✅ built (auto-fill from student record, missing-info checklist, wa.me / copy / download share) |
| Masjid | `masjid_expenses`, `namaz_timings` (+ masjid `funds`, MSJ `receipts`) | `src/db/schema/masjid.ts`, `src/lib/masjid.ts`, `src/app/(app)/masjid/*`, `src/app/api/masjid/*` | ✅ built (3 funds, MSJ receipts via the canonical issuer, Imam/Muazzin/Khadim attendance + salary, expenses, namaz timings + Jumu'ah board; zakat → masjid blocked on all four paths) |
| Notices | `notices` | `src/db/schema/notices.ts`, `src/lib/notices.ts`, `src/app/(app)/notices/*`, `src/app/api/notices/*` | ✅ built |
| Committee / audit reports | derived from `ledger_entries` | `src/lib/reports.ts`, `src/app/(app)/reports/*`, `src/app/api/reports/*` (+ consolidated all-time report in `src/lib/branches.ts`, shown on the branches page) | ✅ built (monthly per-fund opening/income/expense/closing, attendance %, masjid section kept separate, consolidated multi-branch; PEIRA text + CSV export) |
| WhatsApp auto-send | — | — | ⏳ needs production backend — one-tap wa.me links only |
| PWA install / offline sync | — | — | ⏳ not started |

## Canonical helpers (one of each — integration, 20 Dec 2026)

When two modules grew the same helper, the integration pass kept one
and deleted or aliased the other. Import from the canonical home:

| Helper | Canonical home | Notes |
|---|---|---|
| `FundRuleError` (the ONE rejection type) | `src/lib/fund-rules.ts` | `message` IS the Urdu rejection; `.urdu` is the same string. `ledger.ts` / `masjid.ts` re-export it. Two classes used to exist, so an `instanceof` check in one API mapper missed the other's errors. |
| Receipt series, `formatSerial`, `EXPENSE_PURPOSES` | `src/lib/fund-rules.ts` | Pure constants — they live here (not in `ledger.ts` / `receipts.ts`) because those import the DB; a client component importing them would drag `pg` into the browser bundle and break `next build`. |
| `formatRs`, fund/staff/mess/attendance labels, `maskSensitive`, `monthNameUr`, `formatDateUr` | `src/lib/format.ts` | Display formatting only. |
| `waMeLink`, `normalizePkPhone`, `toHijriString`, `todayIsoDate`, `absenceMessageUr`, `masjidReceiptWhatsAppText` | `src/lib/madrasa-helpers.ts` | Pure helpers. `receipts.ts` (`whatsAppLink` / `normalizeWaPhone`), `masjid.ts` and `wifaq.ts` (`waMeLink`) are aliases/re-exports of these. `masjid.ts` keeps a `todayISODate` alias for its existing importers. |
| `parseRsAmount` (user input → integer paisa) | `src/lib/money.ts` | Parsing only; display lives in `format.ts`. |
| API error mapping + JSON body parsing | `src/lib/api-error.ts` (`apiError`, `parseJsonBody`, `monthYearFromSearchParams`) | The single mapper for ALL API routes. Module E's `api-helpers.ts` (`toErrorResponse` / `readJsonBody`) was deleted at integration; its routes now use this file. |
| Active branch | `src/lib/branches.ts` (`resolveActiveBranchId`, pure resolver) + `src/lib/active-branch.ts` (`getActiveBranchId`, the cookie-reading adapter over it) | Two layers, not two mechanisms — the resolver is the one mechanism; the adapter only reads the `madrasa_branch` cookie. |
| Receipt issuance | `src/lib/receipts.ts` (`issueReceiptInTx`) | ONE issuer: `receipts` row + `receipt_counters` bump + ledger income, in the caller's transaction. `createReceipt` wraps it in its own transaction; fee payments and masjid receipts call it inside theirs (with ledger overrides: fee → category `"fee"` / `referenceType "fee_payment"`; masjid → category `"masjid-receipt"`). |
| Committee reports | `src/lib/reports.ts` (monthly, per branch + consolidated) and `src/lib/branches.ts` (`getConsolidatedCommitteeReport`, all-time closing balances) | Two different shapes, both used: the reports page uses the monthly one; the branches page + `/api/branches/report` use the all-time one. |
| Pending transfers | `transfer_group_id LIKE 'pending:%'` | See "Known limitations". Every balance function excludes pending legs: `ledger.ts` (`computeFundBalance`, `getFundBalance`, `getFundBalances`), `masjid.ts` (`computeFundBalances`, `getFundBalances`), `reports.ts` (`computeFundMonthlyReport`), `branches.ts` (via `computeFundBalances`). A cross-module test in `ledger.test.ts` asserts all four views agree while a transfer is pending and after approval. |

## Known limitations (integration, 20 Dec 2026)

- **No live-DB verification yet.** There is no Postgres on this
  machine (no Docker, no `DATABASE_URL`), so the dev server + real
  login + setup flow has never run against a real database. `tsc`,
  tests and `next build` are green, and the pg-mem suite runs the real
  migration — but a live-Postgres smoke run is still an open step
  before any pilot use.
- **pg-mem ROLLBACK limitation.** pg-mem 2.9 silently ignores
  `ROLLBACK`, so a mid-transaction failure cannot be shown to roll
  back in tests. Atomicity is verified by the success path (receipt +
  ledger row written together) and by rejections writing NOTHING
  (validation runs before any write). See the note at the top of
  `src/lib/__tests__/ledger.test.ts`.
- **Transfer approval is encoded, not modelled.** The schema has no
  `transfers` table: a transfer is two ledger rows linked by
  `transferGroupId`, and "pending" is the `pending:<uuid>` prefix on
  that id. A future migration should add a real `transfers` table
  with a status column; the service API (`requestTransfer` /
  `approveTransfer` / `cancelTransfer` / `listPendingTransfers`)
  already hides the encoding, so callers will not need to change.
  Pending transfers move NO money in any balance view (see the table
  above) and are deleted on cancel — they never touched a balance.
- **No live-DB check of the migration either** — `drizzle-kit
  migrate` has only ever run inside pg-mem. Run it against a real
  Postgres before deploying.

## Conventions for module builders

- **Every table gets `branch_id`.** Every query filters by the user's branch.
- **Amounts are integer paisa** (`Rs * 100`). Never floats for money.
- **Never trust the client.** Every page/route starts with `requireUser()`
  (or `requireRole(...)`); role checks are server-side.
- **Ustad role must not see** student B-Form / DOB / address — mask them in
  the service layer, not just the UI.
- **Zakat paths go through `fund-rules.ts`** — add a test for every new path.
- **No seed/demo data.** The app starts empty.
