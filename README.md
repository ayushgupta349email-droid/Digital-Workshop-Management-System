# Ayush Enterprise — Digital Workshop Management System

An offline-first, mobile-friendly **Workshop Work, Billing & Accounts Management System** built for **Ayush Enterprise** with **React + TypeScript + Tailwind CSS (Light & Dark Mode) + Dexie (IndexedDB) + PWA**, connected to **Supabase** and ready for **Vercel**.

## Two Dedicated Portals
1. **Office / Admin Portal** — Full access to Dashboard, Voice Work Register, Work & Jobs, Customers, Work Challans, Weekly Billing, Payments & Receipts, Ledger & Dues, Reports & Exports, Workers & Portal Password, Audit & History, and Business Settings.
2. **Workshop Manager / Worker Portal** — Password-protected by Admin (editable anytime in **Workers & Password**). Simple Android-friendly portal to record work via natural/guided voice or manual entry and view own recorded entries — zero financial data exposed.

## Key Features
- **No Forced Item Directory** — Records exact spoken or written work descriptions freely from voice (`en-IN`, `hi-IN`, `gu-IN`, `mr-IN`) or manual input.
- **Full Light & Dark Mode** — Toggle seamlessly inside both Admin & Worker portals (printed bills/challans/receipts always print cleanly on white paper).
- **Offline-First PWA** — Works without internet on Android phones and syncs later to Supabase.
- **Complete Accounting Integrity** — Immutable bill snapshots, automatic carried-forward balances (never double-charged), partial/instalment/advance payments, FIFO or specific-bill allocation, reversal audit trail.
- **Exports & Sharing** — Downloadable PDF bills/challans/receipts/statements, WhatsApp sharing, Excel (`.xlsx`) & CSV reports.

## Local Quick Start
```bash
npm install
npm run dev
```

*Default first-time portal passwords (editable anytime in Admin → Workers & Password):*
- Admin Portal: `admin123`
- Worker Portal: `worker123`

## Supabase Setup
Open **Supabase Dashboard → SQL Editor**, paste and run [SETUP_ALL_IN_ONE.sql](supabase/SETUP_ALL_IN_ONE.sql), then open **Business Settings** inside the app to check the DB and sign in.
