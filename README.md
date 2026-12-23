# Allstate Fund Pros CRM (Next.js)

Rebuild of the single-file Allstate Fund Pros CRM as a Next.js App Router app. **Phase 1: UI only, no database.**

## Run

```bash
npm install
npm run dev        # http://localhost:3000
```

## How it is built (UI phase)

- `app/layout.tsx`: html, fonts, original CSS (`app/legacy.css`, verbatim). Tailwind is installed without its base reset.
- `app/(crm)/layout.tsx` + `components/shell/*`: React shell. Sidebar (live badges, Spaces, day/night), top bar, user chip and phone menu are React; search, notifications, modals and Copilot are still drawn by the original engine.
- **React pages** (`components/pages/*`, routes in `app/(crm)/<page>/page.tsx`): Home, Leads, Deals (list / board / funnel), Contacts, Intake, Tasks, Calendar. Same markup and text as the original, checked element by element.
- **Engine pages** (`app/(crm)/[...slug]`, `app/(crm)/deals/[id]`): everything else, drawn by the original engine (`public/legacy/crm-engine.js`) until converted.
- `app/(auth)/login`, `/signup`, `/reset-password`: account screens (UI only; Supabase Auth comes next).
- `lib/crm/store.ts`: `useCrm()` reads live data from the engine (`window.__CRM`) and redraws on change. Saving actions (new, edit, convert, drag on the board, tick a task) still run the original handlers via `data-act`, so behaviour is unchanged.
- `scripts/extract-legacy.mjs`: regenerates the legacy files from the original `index.html` (`npm run extract`).

Data still lives in browser localStorage, exactly like the original, until the Supabase phase.

## Database (Supabase)

Project `funding-crm` (US East). Schema lives in `supabase/migrations/` and is already applied:

1. `..._foundation.sql`: workspaces, profiles, members (owner / agent), invites, sign-up trigger.
   The first person to sign up becomes the owner; others join through an invite.
2. `..._crm_tables.sql`: stages, products, workflows, rules, lenders, merchants, leads, deals,
   submissions, offers, fundings (commission = amount × points / 100), documents, activities,
   tasks, calendar events (+ `calendar_items` view), contacts, intake, calls, SMS, marketing,
   automation runs, audit log, notifications, Google Sheets import ledger.
3. `..._security.sql`: Row Level Security on every table and a private `deal-documents` storage bucket.
   Owner sees everything; agents see only their own leads and deals and what is attached to them.
4. `..._tuning.sql`: foreign-key indexes from the Supabase advisor.

Setup: copy `.env.example` to `.env.local`, then `npm run db:check`.
The app still reads and writes browser storage until the pages are switched over.

## Logins (Supabase Auth)

- `/signup`, `/login`, `/reset-password`, `/update-password`: email and password accounts.
  Email confirmation is on. Google sign-in shows a clear message until the Google provider is enabled in Supabase.
- `proxy.ts` refreshes the session on every request and sends signed-out visitors to `/login?next=...`.
- `app/auth/callback` and `app/auth/confirm` finish email confirmation, password reset and Google sign-in.
- `app/(crm)/layout.tsx` loads the signed-in member (name, role, workspace). No membership → `/no-access`.
- Roles are granted only after the email is confirmed: the first confirmed account becomes owner,
  later accounts need an invite (migration `..._confirmed_signup.sql`).
- User menu (top right): name, email, role, change password, log out.

Note: Supabase's built-in email only delivers to your Supabase team's addresses and is rate limited.
Add your own SMTP (Supabase → Authentication → Emails) before inviting agents.

## Data (Supabase)

All CRM data now lives in Supabase. Nothing is kept in browser storage any more.

- `components/shell/DataBoot.tsx` loads the workspace before the CRM starts and shows a small
  Saved / Saving… / Not saved indicator (bottom right).
- `lib/crm/sync.ts` turns the app's records into table rows and back. After every change it writes only
  the rows that changed. Each table has `code` (the app's id, e.g. D-1001) and `extra` (any field without
  its own column), so nothing is lost.
- First login by the owner: the CRM's starting data (the lenders and deals built into the app) is imported
  once, then the page reloads from the database. A failed attempt is cleared before a retry.
- Agents load only their own leads and deals (row level security). New deal numbers never clash with
  deals they cannot see (`crm_code_floor`).
- Log in and log out do a full page load, so no data from a previous session stays in memory.

## Google Sheets + Gmail (read only)

Owner only, at **Workspace → Google Sheets & Gmail** (`/google`).

- **Connect Google:** asks Google for two read-only permissions (`spreadsheets.readonly`, `gmail.readonly`). The refresh token is encrypted (AES-256-GCM) before it is stored; the key is only in the server environment. Disconnect revokes it at Google and deletes it.
- **Sheets:** paste a link, pick the tab and header row, and match columns to CRM fields (guessed automatically). Two kinds:
  - *Deals sent to lenders* (like SUBMISSION PAGE 2026): one row per submission, grouped into one deal per business. Unknown lenders are added.
  - *Lenders and criteria* (like LENDER CRITERIA 2.0): one row per lender.
  Re-importing is safe: each sheet row is remembered with a fingerprint, unchanged rows are skipped, changed rows update the same records, and values typed in the CRM are never overwritten. Problem rows are listed with their row number.
- **Gmail:** reads subject, addresses and Gmail's preview only, never the full body, and never sends, changes or deletes mail. Emails to or from a deal's contact email go on that deal's timeline; emails with attachments from unknown senders go to Intake. Each email is saved once. Leads have no timeline screen yet, so lead matches are stored but not shown.
- Imports wait until the owner has opened the CRM once (first-visit setup).

**To turn it on:**
1. Google Cloud console → create a project → enable *Google Sheets API* and *Gmail API*.
2. *OAuth consent screen*: External, add your Google account as a test user, add the two scopes above.
3. *Credentials → Create OAuth client → Web application*. Authorized redirect URI: `http://localhost:3000/auth/google/callback` (add the live address later).
4. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_TOKEN_KEY` (`openssl rand -base64 32`) in `.env.local`, then restart `npm run dev`.

**Tests:** `npm test` (mapping, matching, encryption). `tests/integration/*.mts` run against the database as a signed-in owner with Google faked (see the comments at the top of each file).

## Social media (`/social-media`)

Plans and publishes posts to Facebook Pages, Instagram, TikTok, LinkedIn, Threads and X. Also a section on Marketing.

- Run `supabase/migrations/20261224000051_social_media.sql` first. It also starts a timer that calls `/api/cron/social` every 5 minutes.
- Each network needs an app of your own: see `.env.example` for the names and **Settings** on the page for the steps and return addresses. Tokens are encrypted with `GOOGLE_TOKEN_KEY` and never reach the browser.
- `lib/social/api.ts` talks to the networks, `lib/social/engine.ts` keeps the state. "Sending" is saved right before the request that makes a post public, so a run that stops half way never posts twice.

## Going live on Vercel (not done yet)

Nothing is published. When you decide to go live:

1. **Before publishing**
   - Delete the `DEV_NO_AUTH=1` line from `.env.local` (it does nothing in production builds, but remove it anyway).
   - In Google Cloud, reset the OAuth client secret (it was shared in a chat) and use the new one.
   - In Supabase → Authentication, turn on leaked-password protection and add your own email sender (SMTP), so invite and reset emails reach people.
2. **Push the code** to the GitHub repo (`data/legacy-seed.cjs` stays out of Git on purpose; your workspace is already set up, so it is not needed online).
3. **Vercel → New project** from that repo. Framework: Next.js, default build settings.
4. **Environment variables** in Vercel (Production):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`
   - `ANTHROPIC_API_KEY` (for Claude reading PDFs and emails)
   - Do not add `DEV_NO_AUTH`.
5. **Addresses**
   - Supabase → Authentication → URL configuration: set the Site URL to the Vercel address and add `https://<your-app>.vercel.app/auth/callback`.
   - Google Cloud → your OAuth client: add `https://<your-app>.vercel.app/auth/google/callback` as a redirect URI and the address as an origin.
6. Open the live address, log in, and check Home, a deal page, a file upload and the Google page.

## Next phases

1. Supabase schema, migrations, auth (owner / agent), RLS.
2. Replace localStorage with database reads and writes; move pages from the engine to React components one at a time; port calculations to TypeScript with tests that compare against the original.
3. Google Sheets + Gmail read-only sync, Supabase Storage for documents, server-side Claude reading.
4. Tests, GitHub, Vercel.

**Note:** the original file contains real-looking lender contacts and ~141 business records (`SHEET_LENDERS`, `IMPORT_DEALS2/3`). They are copied into `public/legacy/crm-engine.js`. Remove them before this repo is pushed anywhere public.
