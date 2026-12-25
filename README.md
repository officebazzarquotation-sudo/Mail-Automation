# OB Mail Automation

Isolated AI-powered customer email application built with **React 19 + Vite + Tailwind v4**, **Vercel Node Serverless (`sin1`)**, **Neon PostgreSQL**, **Google Gemini API**, and **Zoho Mail SMTP** (with a modular **Zoho ZeptoMail** adapter ready for higher volume).

## Database Safety Guarantees
- Strictly **SELECT-only** on existing OB Analytical Software tables (`customers`, `invoices`, `invoice_items`, `products`, `product_categories`, `customer_follow_up_meta`, `follow_up_events`, `report_coverage`).
- Creates and writes **only** to new `email_*` tables (`email_users`, `email_sessions`, `email_settings`, `email_templates`, `email_contacts`, `email_campaigns`, `email_queue`, `email_logs`, `email_unsubscribes`).
- Excel-imported email contacts are stored in `email_contacts` only — `customers.email` is never modified.
- Use `db/roles.sql` to create a dedicated least-privilege Neon role (`ob_mail_app`).

## Local Setup

```bash
npm install
cp .env.example .env.local
# Fill in DATABASE_URL, GEMINI_API_KEY, ZOHO_EMAIL, ZOHO_APP_PASSWORD,
# UNSUBSCRIBE_SECRET, CRON_SECRET, PUBLIC_BASE_URL, OWNER_EMAIL, OWNER_PASSWORD

npm run db:inspect      # Read-only check of existing Neon schema & email counts
npm run db:migrate      # Idempotent creation of email_* tables only
npm run db:seed-owner   # Create/update isolated owner login (scrypt hash)

npm test                # Run Vitest unit tests
npm run build           # Typecheck + build api/index.mjs + Vite production bundle
npm run dev             # Start local dev server (http://127.0.0.1:5174)
```

## Vercel Deployment (`sin1` Region)
1. Import `https://github.com/officebazzarquotation-sudo/Mail-Automation` into Vercel.
2. Add Environment Variables (Production + Preview as appropriate):
   - `DATABASE_URL` (recommended: `ob_mail_app` least-privilege role from `db/roles.sql`)
   - `GEMINI_API_KEY`
   - `ZOHO_EMAIL`
   - `ZOHO_APP_PASSWORD`
   - `ZOHO_SMTP_HOST` (`smtp.zoho.in`)
   - `ZOHO_SMTP_PORT` (`465`)
   - `ZOHO_FROM_NAME` (`Office Bazzar`)
   - `UNSUBSCRIBE_SECRET` (64-char random hex)
   - `CRON_SECRET` (64-char random hex)
   - `PUBLIC_BASE_URL` (your deployed Vercel URL)
   - Optional future switch: `EMAIL_PROVIDER=zeptomail`, `ZEPTOMAIL_API_KEY`
3. Deploy — `vercel.json` pins the function region to `sin1` (Singapore, matching Neon `ap-southeast-1`).

## Zoho Mail Deliverability Checklist (SPF / DKIM / DMARC)
- **SPF:** Add/verify TXT record at root domain (`@`):
  `v=spf1 include:zoho.in ~all` (merge with any existing `v=spf1` record — never have two!)
- **DKIM:** Zoho Mail Admin Console → Email Authentication → DKIM → generate selector (`zmail._domainkey`) and add the TXT record to your DNS, then click **Verify**.
- **DMARC:** Add TXT record at `_dmarc`:
  `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.in; adkim=r; aspf=r` (tighten to `p=quarantine` once reports look clean).
- **App Password:** Zoho Account → Security → App Passwords → generate a dedicated password for `ZOHO_APP_PASSWORD`.
- **Warmup:** Start at 20–30 emails/day with `send_delay_ms = 2000` before raising limits.
