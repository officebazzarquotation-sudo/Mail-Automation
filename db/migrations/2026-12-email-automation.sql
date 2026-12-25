-- =============================================================================
-- OB Mail Automation — Isolated Email Tables Migration
-- Strictly creates ONLY new tables prefixed with `email_`.
-- NEVER alters, deletes, or cascades against existing OB Analytical Software tables.
-- Safe to run multiple times (idempotent).
-- =============================================================================

-- 1. Isolated owner authentication (leaves app_users untouched)
CREATE TABLE IF NOT EXISTS email_users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (char_length(trim(email)) > 3),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Isolated HttpOnly sessions (leaves user_sessions untouched)
CREATE TABLE IF NOT EXISTS email_sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES email_users (id) ON DELETE CASCADE,
  user_agent text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_sessions_user_id
  ON email_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_email_sessions_expires_at
  ON email_sessions (expires_at);

-- 3. Singleton application settings
CREATE TABLE IF NOT EXISTS email_settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  daily_send_limit integer NOT NULL DEFAULT 30 CHECK (daily_send_limit BETWEEN 1 AND 500),
  cooldown_days integer NOT NULL DEFAULT 7 CHECK (cooldown_days BETWEEN 0 AND 180),
  send_delay_ms integer NOT NULL DEFAULT 2000 CHECK (send_delay_ms BETWEEN 250 AND 30000),
  sender_name text NOT NULL DEFAULT 'Office Bazzar',
  reply_to_email text NOT NULL DEFAULT '',
  company_name text NOT NULL DEFAULT 'Office Bazzar',
  company_address text NOT NULL DEFAULT '',
  company_phone text NOT NULL DEFAULT '',
  email_signature_text text NOT NULL DEFAULT 'Warm regards,\nOffice Bazzar Team',
  unsubscribe_footer_text text NOT NULL DEFAULT 'You are receiving this email because you are a valued business contact of Office Bazzar.',
  allow_financial_data_in_ai boolean NOT NULL DEFAULT false,
  auto_send_default boolean NOT NULL DEFAULT false,
  public_base_url text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO email_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 4. Email templates (7 OB presets + custom templates)
CREATE TABLE IF NOT EXISTS email_templates (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (char_length(trim(slug)) > 0),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  category text NOT NULL CHECK (category IN (
    'grace_period', 'overdue', 'reactivation', 'repeat_checkin', 'festival', 'thank_you', 'custom'
  )),
  target_segment text NOT NULL DEFAULT 'all' CHECK (target_segment IN (
    'all', 'grace_period', 'current_fy_overdue', 'reactivation',
    'repeat_development', 'new_business', 'active'
  )),
  default_tone text NOT NULL DEFAULT 'warm_professional' CHECK (default_tone IN (
    'warm_professional', 'friendly', 'formal', 'concise', 'festive'
  )),
  subject_template text NOT NULL DEFAULT '',
  body_instructions text NOT NULL DEFAULT '',
  is_marketing boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO email_templates (id, slug, name, category, target_segment, default_tone, subject_template, body_instructions, is_marketing)
VALUES
  (
    'tpl-grace-period',
    'grace-period-gentle-reminder',
    'Grace Period Gentle Reminder',
    'grace_period',
    'grace_period',
    'warm_professional',
    'Quick check-in on your upcoming office supplies, {{customer_name}}',
    'Write a warm, helpful check-in for a regular customer who is within their 7-day grace window after their usual reorder date. DO NOT use pushy or "overdue" language. Offer to help check stock or prepare a quote whenever convenient.',
    false
  ),
  (
    'tpl-overdue-reorder',
    'overdue-reorder-follow-up',
    'Overdue Reorder Follow-up',
    'overdue',
    'current_fy_overdue',
    'warm_professional',
    'Checking in on your next supply requirement — {{customer_name}}',
    'Write a polite, concise B2B follow-up for a regular customer whose expected reorder window has passed. Mention that we are ready to assist with pricing, stock availability, or quick dispatch if they have an upcoming requirement.',
    false
  ),
  (
    'tpl-reactivation',
    'customer-reactivation-winback',
    'Customer Reactivation / Win-back',
    'reactivation',
    'reactivation',
    'friendly',
    'We would love to support {{customer_name}} again',
    'Write a friendly reconnection email to a regular customer from a previous financial year who has not ordered recently. Thank them for their past association, ask if anything changed in their requirements, and offer a fresh quote or catalogue.',
    true
  ),
  (
    'tpl-repeat-checkin',
    'repeat-purchase-check-in',
    'Repeat Purchase Check-in',
    'repeat_checkin',
    'repeat_development',
    'warm_professional',
    'Hope your last order from {{company_name}} worked well',
    'Write a supportive check-in for a customer who has ordered 1 or 2 times and has not purchased for 30+ days. Ask how their previous items worked out and let them know we are happy to help with replenishment or additional office needs. Do not imply a predicted reorder cycle.',
    false
  ),
  (
    'tpl-festival-wishes',
    'festival-special-wishes',
    'Festival / New Year / Special Wishes',
    'festival',
    'all',
    'festive',
    'Warm {{occasion}} wishes from {{company_name}}',
    'Write a genuine, respectful, non-salesy greeting email for the specified occasion (e.g., Diwali, Pongal, New Year, Republic Day). Keep it tasteful, concise, and appropriate for a B2B relationship. Include only a brief appreciative sign-off without pushy sales pitches.',
    true
  ),
  (
    'tpl-thank-you',
    'thank-you-after-purchase',
    'Thank-You After Purchase',
    'thank_you',
    'active',
    'friendly',
    'Thank you for your recent order, {{customer_name}}',
    'Write a brief, sincere thank-you email acknowledging the customer''s recent order. Invite them to reply directly if they need any assistance, copies, or follow-up support.',
    false
  ),
  (
    'tpl-custom-campaign',
    'custom-campaign',
    'Custom Campaign',
    'custom',
    'all',
    'warm_professional',
    'Update from {{company_name}}',
    'Follow the Owner''s custom instructions, occasion, and tone closely to write a polished, authentic B2B email.',
    true
  )
ON CONFLICT (slug) DO NOTHING;

-- 5. Isolated imported/manual email contacts (leaves customers.email strictly read-only)
CREATE TABLE IF NOT EXISTS email_contacts (
  customer_id text PRIMARY KEY,
  email text NOT NULL CHECK (char_length(trim(email)) > 3),
  normalized_email text NOT NULL,
  source text NOT NULL DEFAULT 'excel_import' CHECK (source IN ('excel_import', 'manual')),
  verified boolean NOT NULL DEFAULT false,
  import_batch_id text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  updated_by text REFERENCES email_users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_contacts_normalized_email
  ON email_contacts (normalized_email);
CREATE INDEX IF NOT EXISTS idx_email_contacts_import_batch
  ON email_contacts (import_batch_id) WHERE import_batch_id <> '';

-- 6. Email campaigns
CREATE TABLE IF NOT EXISTS email_campaigns (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  template_id text REFERENCES email_templates (id) ON DELETE SET NULL,
  segment_filter text NOT NULL DEFAULT 'all',
  occasion text NOT NULL DEFAULT '',
  tone text NOT NULL DEFAULT 'warm_professional',
  custom_instructions text NOT NULL DEFAULT '',
  auto_send boolean NOT NULL DEFAULT false,
  include_financials boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'draft', 'queued', 'sending', 'paused', 'completed', 'cancelled'
  )),
  created_by text REFERENCES email_users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_campaigns_created_at
  ON email_campaigns (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_status
  ON email_campaigns (status);

-- 7. Personalized approval & send queue with DB-level duplicate prevention
CREATE TABLE IF NOT EXISTS email_queue (
  id text PRIMARY KEY,
  campaign_id text NOT NULL REFERENCES email_campaigns (id) ON DELETE CASCADE,
  customer_id text NOT NULL,
  recipient_email text NOT NULL,
  recipient_name text NOT NULL DEFAULT '',
  segment text NOT NULL DEFAULT '',
  template_id text REFERENCES email_templates (id) ON DELETE SET NULL,
  subject text NOT NULL,
  body_html text NOT NULL,
  body_text text NOT NULL,
  is_marketing boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN (
    'pending_approval', 'approved', 'rejected', 'sending', 'sent', 'failed', 'skipped'
  )),
  suppression_reason text,
  scheduled_for date NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  approved_by text REFERENCES email_users (id) ON DELETE SET NULL,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_email_queue_status_scheduled
  ON email_queue (status, scheduled_for, created_at);
CREATE INDEX IF NOT EXISTS idx_email_queue_customer_sent
  ON email_queue (customer_id, sent_at DESC) WHERE sent_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_queue_campaign
  ON email_queue (campaign_id, status);

-- 8. Immutable send / skip / failure / test / unsubscribe audit log
CREATE TABLE IF NOT EXISTS email_logs (
  id bigserial PRIMARY KEY,
  queue_id text REFERENCES email_queue (id) ON DELETE SET NULL,
  campaign_id text REFERENCES email_campaigns (id) ON DELETE SET NULL,
  customer_id text,
  recipient_email text NOT NULL,
  subject text NOT NULL DEFAULT '',
  template_slug text NOT NULL DEFAULT '',
  provider text NOT NULL DEFAULT 'zoho_smtp' CHECK (provider IN (
    'zoho_smtp', 'zeptomail', 'dry_run'
  )),
  provider_message_id text,
  status text NOT NULL CHECK (status IN (
    'sent', 'failed', 'skipped', 'test_sent', 'unsubscribed'
  )),
  reason text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_logs_created_at
  ON email_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_status_created
  ON email_logs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_customer_created
  ON email_logs (customer_id, created_at DESC) WHERE customer_id IS NOT NULL;

-- 9. Hard unsubscribe suppression list
CREATE TABLE IF NOT EXISTS email_unsubscribes (
  id bigserial PRIMARY KEY,
  normalized_email text NOT NULL UNIQUE CHECK (char_length(trim(normalized_email)) > 3),
  customer_id text,
  source text NOT NULL DEFAULT 'one_click_link' CHECK (source IN ('one_click_link', 'manual')),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_unsubscribes_created_at
  ON email_unsubscribes (created_at DESC);
