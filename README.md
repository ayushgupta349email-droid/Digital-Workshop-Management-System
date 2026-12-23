# Complete Digital Workshop Management System

An offline-first, mobile-friendly **Workshop Work, Billing & Accounts Management System** built with **React + TypeScript + Tailwind CSS + Dexie (IndexedDB) + PWA**, ready to connect to **Supabase** and deploy on **Vercel**.

## Included Modules (All 10)
1. **Voice Work Register** — Multilingual Web Speech API (`en-IN`, `hi-IN`, `gu-IN`, `mr-IN`), natural multi-item parser, Guided Q&A mode, manual entry fallback, voice payment entry, quick-create customers/items.
2. **Customer Management** — Customer profiles, opening balance migration from physical diary, tabbed account view.
3. **Work & Job Management** — Unbilled / Draft / Billed / Cancelled workflow, separate work recording vs billing, rate assignment later, hydraulic item directory with voice aliases.
4. **Challan & Billing** — Non-financial (or optional amount) Work Challans (`WC-xxxxx`), dedicated **Weekly Billing** wizard, immutable bill snapshots (`WB-xxxxx`), automatic carried-forward previous balance (never double-debited!), PDF & WhatsApp sharing.
5. **Payment Management** — Full, partial, instalment & advance payments (`RC-xxxxx`), Cash / UPI / Bank / Cheque, allocation rules (`specific bill` / `oldest first FIFO` / `advance`), payment reversal with reason.
6. **Customer Ledger & Dues** — Running double-entry style ledger, exact reconciliation, dues ageing (`0–7`, `8–30`, `31–60`, `60+` days), as-of-date balances, adjustments/credit notes, printable account statements.
7. **Reports & Exports** — Dashboard KPIs (billed, collected & outstanding tracked separately), monthly Billed vs Received chart, unbilled & pending payment reminders, Excel (`.xlsx`), CSV & PDF exports.
8. **Workers & User Management** — Role-based access (`owner`, `office_admin`, `worker`, `accounts`), device registry, permission matrix.
9. **Audit & History** — Immutable log of creations, edits, bill issues, cancellations, reversals & adjustments.
10. **Business Settings** — Branding, logo upload, document prefixes, weekly billing cycle, optional GST/tax toggle, diary migration reset tools, Supabase sync status.

## Local Quick Start
```bash
npm install
npm run dev
```

## Connect Supabase Backend
1. Create a project in Supabase.
2. Open **SQL Editor** and run in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_functions.sql`
   - `supabase/seed.sql` *(optional default hydraulic items)*
3. Copy `.env.example` to `.env.local` and fill in:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (or Publishable key)
4. Restart `npm run dev`.

## Deploy to Vercel
Push this repository to GitHub, import it in Vercel, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Project Settings → Environment Variables**, and deploy (`vercel.json` handles SPA routing).
