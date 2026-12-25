-- =============================================================================
-- OB Mail Automation — Least-Privilege Neon Database Role
-- Run this as the Neon database owner AFTER db/migrations/2026-12-email-automation.sql.
--
-- Replace 'CHANGE_ME_STRONG_PASSWORD' with a strong generated password before running!
-- Then set DATABASE_URL in Vercel/.env.local to this role's connection string so
-- Postgres itself enforces SELECT-only on all OB Analytical Software tables.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ob_mail_app') THEN
    CREATE ROLE ob_mail_app LOGIN PASSWORD 'CHANGE_ME_STRONG_PASSWORD';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO ob_mail_app;

-- Strictly revoke any accidental default write privileges on public schema
REVOKE CREATE ON SCHEMA public FROM ob_mail_app;

-- Explicitly grant SELECT-only on OB Analytical Software reference tables
GRANT SELECT ON TABLE
  public.customers,
  public.invoices,
  public.invoice_items,
  public.products,
  public.product_categories,
  public.customer_follow_up_meta,
  public.follow_up_events,
  public.report_coverage
TO ob_mail_app;

-- Grant full CRUD strictly on email_* tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.email_users,
  public.email_sessions,
  public.email_settings,
  public.email_templates,
  public.email_contacts,
  public.email_campaigns,
  public.email_queue,
  public.email_logs,
  public.email_unsubscribes
TO ob_mail_app;

-- Grant sequence usage for bigserial columns on email_* tables only
GRANT USAGE, SELECT ON SEQUENCE
  public.email_logs_id_seq,
  public.email_unsubscribes_id_seq
TO ob_mail_app;
