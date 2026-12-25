import { neon } from "@neondatabase/serverless"
import { istStartOfDayIso, kolkataDate } from "../src/domain/dates"
import { normalizeEmail } from "../src/domain/email-safety"
import type {
  AuthUser,
  CustomerRecord,
  EmailCampaign,
  EmailLogItem,
  EmailProviderName,
  EmailQueueItem,
  EmailSettings,
  EmailTemplate,
  EmailTone,
  LogStatus,
  QueueStatus,
  UnsubscribeEntry,
  VerificationStatus,
} from "../src/domain/types"

export type SqlClient = ReturnType<typeof neon>

export function createDb(databaseUrl: string): SqlClient {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured on the server.")
  }
  return neon(databaseUrl)
}

const DEFAULT_SETTINGS: EmailSettings = {
  dailySendLimit: 30,
  cooldownDays: 7,
  sendDelayMs: 2000,
  senderName: "Office Bazzar",
  replyToEmail: "",
  companyName: "Office Bazzar",
  companyAddress: "",
  companyPhone: "",
  emailSignatureText: "Warm regards,\nOffice Bazzar Team",
  unsubscribeFooterText:
    "You are receiving this email because you are a valued business contact of Office Bazzar.",
  allowFinancialDataInAi: false,
  autoSendDefault: false,
  publicBaseUrl: "",
}

function asIsoDate(value: unknown): string | null {
  if (!value) return null
  if (value instanceof Date) return kolkataDate(value)
  const s = String(value)
  return s ? s.slice(0, 10) : null
}

function asIsoTs(value: unknown): string {
  if (!value) return new Date().toISOString()
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

// ---------------------------------------------------------------------------
// Auth (email_users & email_sessions ONLY — never touches app_users)
// ---------------------------------------------------------------------------

export async function getEmailUserByEmail(
  sql: SqlClient,
  email: string,
): Promise<(AuthUser & { passwordHash: string; active: boolean }) | null> {
  const rows = (await sql`
    SELECT id, email, name, role, password_hash, active
    FROM email_users
    WHERE lower(email) = ${normalizeEmail(email)}
    LIMIT 1
  `) as Record<string, unknown>[]
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    role: "owner",
    passwordHash: String(r.password_hash),
    active: Boolean(r.active),
  }
}

export async function createEmailSession(
  sql: SqlClient,
  input: { tokenHash: string; userId: string; userAgent: string; expiresAt: Date },
): Promise<void> {
  await sql`
    INSERT INTO email_sessions (token_hash, user_id, user_agent, expires_at)
    VALUES (${input.tokenHash}, ${input.userId}, ${input.userAgent.slice(0, 300)}, ${input.expiresAt.toISOString()})
  `
}

export async function getSessionUser(sql: SqlClient, tokenHash: string): Promise<AuthUser | null> {
  const rows = (await sql`
    SELECT u.id, u.email, u.name, u.role
    FROM email_sessions s
    JOIN email_users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > now()
      AND u.active = true
    LIMIT 1
  `) as Record<string, unknown>[]
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    role: "owner",
  }
}

export async function deleteEmailSession(sql: SqlClient, tokenHash: string): Promise<void> {
  await sql`DELETE FROM email_sessions WHERE token_hash = ${tokenHash}`
}

// ---------------------------------------------------------------------------
// Strictly SELECT-only readers for existing OB Analytical Software tables
// (+ LEFT JOIN to our own isolated email_contacts table)
// ---------------------------------------------------------------------------

export async function fetchInvoiceCoverageThrough(sql: SqlClient): Promise<string | null> {
  const rows = (await sql`
    SELECT covered_through::text AS covered_through
    FROM report_coverage
    WHERE report_type = 'invoice'
    LIMIT 1
  `) as Record<string, unknown>[]
  return asIsoDate(rows[0]?.covered_through)
}

export async function fetchCustomerRecordsReadOnly(sql: SqlClient): Promise<CustomerRecord[]> {
  const [customers, invoiceAgg, recentItems, latestFollowUps] = (await Promise.all([
    sql`
      SELECT
        c.id,
        c.name,
        c.normalized_name,
        c.city,
        COALESCE(c.email, '') AS customer_email,
        ec.email AS override_email,
        COALESCE(ec.verified, false) AS override_verified,
        COALESCE(m.verification_status, 'unverified') AS verification_status,
        m.contact_suspended_until::text AS contact_suspended_until,
        COALESCE(m.auto_followup_disabled, false) AS auto_followup_disabled
      FROM customers c
      LEFT JOIN customer_follow_up_meta m ON m.customer_id = c.id
      LEFT JOIN email_contacts ec ON ec.customer_id = c.id
      ORDER BY c.name ASC
    `,
    sql`
      SELECT
        customer_id,
        array_agg(DISTINCT bill_date::text ORDER BY bill_date::text) AS bill_dates,
        (array_agg(bill_amount_paise ORDER BY bill_date DESC))[1] AS last_amount_paise,
        sum(bill_amount_paise)::bigint AS total_amount_paise
      FROM invoices
      GROUP BY customer_id
    `,
    sql`
      SELECT
        sub.customer_id,
        array_agg(sub.product_name) AS product_names
      FROM (
        SELECT
          i.customer_id,
          p.name AS product_name,
          row_number() OVER (PARTITION BY i.customer_id ORDER BY max(i.bill_date) DESC, p.name ASC) AS rn
        FROM invoice_items ii
        JOIN invoices i ON i.bill_no = ii.invoice_bill_no
        JOIN products p ON p.id = ii.product_id
        GROUP BY i.customer_id, p.name
      ) sub
      WHERE sub.rn <= 6
      GROUP BY sub.customer_id
    `,
    sql`
      SELECT DISTINCT ON (customer_id)
        customer_id,
        contact_date::text AS contact_date,
        outcome
      FROM follow_up_events
      ORDER BY customer_id, contact_date DESC, created_at DESC
    `,
  ])) as Record<string, unknown>[][]

  const invoiceByCust = new Map<
    string,
    { dates: string[]; lastAmountPaise: number | null; totalAmountPaise: number | null }
  >()
  for (const row of invoiceAgg) {
    const cid = String(row.customer_id)
    const rawDates = Array.isArray(row.bill_dates) ? row.bill_dates : []
    invoiceByCust.set(cid, {
      dates: rawDates.map((d) => String(d).slice(0, 10)).filter(Boolean),
      lastAmountPaise: row.last_amount_paise != null ? Number(row.last_amount_paise) : null,
      totalAmountPaise: row.total_amount_paise != null ? Number(row.total_amount_paise) : null,
    })
  }

  const productsByCust = new Map<string, string[]>()
  for (const row of recentItems) {
    const cid = String(row.customer_id)
    const names = Array.isArray(row.product_names)
      ? row.product_names.map((n) => String(n).trim()).filter(Boolean)
      : []
    if (names.length > 0) productsByCust.set(cid, names)
  }

  const followUpByCust = new Map<string, { date: string | null; outcome: string | null }>()
  for (const row of latestFollowUps) {
    followUpByCust.set(String(row.customer_id), {
      date: asIsoDate(row.contact_date),
      outcome: row.outcome ? String(row.outcome) : null,
    })
  }

  return customers.map((c) => {
    const id = String(c.id)
    const customerEmail = String(c.customer_email ?? "").trim()
    const overrideEmail = c.override_email ? String(c.override_email).trim() : null
    const effectiveEmail = overrideEmail || customerEmail
    const emailSource: "email_contacts" | "customers" | "none" = overrideEmail
      ? "email_contacts"
      : customerEmail
        ? "customers"
        : "none"
    const fu = followUpByCust.get(id)
    const inv = invoiceByCust.get(id)

    return {
      id,
      name: String(c.name),
      normalizedName: String(c.normalized_name ?? ""),
      city: String(c.city ?? ""),
      customerEmail,
      overrideEmail,
      overrideVerified: Boolean(c.override_verified),
      effectiveEmail,
      emailSource,
      verificationStatus: String(c.verification_status ?? "unverified") as VerificationStatus,
      contactSuspendedUntil: asIsoDate(c.contact_suspended_until),
      autoFollowupDisabled: Boolean(c.auto_followup_disabled),
      billDates: inv?.dates ?? [],
      lastAmountPaise: inv?.lastAmountPaise ?? null,
      totalAmountPaise: inv?.totalAmountPaise ?? null,
      recentProductNames: productsByCust.get(id) ?? [],
      lastFollowUpDate: fu?.date ?? null,
      lastFollowUpOutcome: fu?.outcome ?? null,
    }
  })
}

export async function fetchCustomerLookupForImport(sql: SqlClient) {
  const rows = (await sql`
    SELECT
      c.id,
      c.name,
      c.normalized_name,
      COALESCE(c.email, '') AS customer_email,
      ec.email AS override_email
    FROM customers c
    LEFT JOIN email_contacts ec ON ec.customer_id = c.id
  `) as Record<string, unknown>[]
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    normalizedName: String(r.normalized_name ?? ""),
    customerEmail: String(r.customer_email ?? ""),
    overrideEmail: r.override_email ? String(r.override_email) : null,
  }))
}

// ---------------------------------------------------------------------------
// email_settings
// ---------------------------------------------------------------------------

export async function fetchSettings(sql: SqlClient): Promise<EmailSettings> {
  const rows = (await sql`SELECT * FROM email_settings WHERE id = 1 LIMIT 1`) as Record<
    string,
    unknown
  >[]
  const r = rows[0]
  if (!r) return { ...DEFAULT_SETTINGS }
  return {
    dailySendLimit: Number(r.daily_send_limit ?? 30),
    cooldownDays: Number(r.cooldown_days ?? 7),
    sendDelayMs: Number(r.send_delay_ms ?? 2000),
    senderName: String(r.sender_name ?? DEFAULT_SETTINGS.senderName),
    replyToEmail: String(r.reply_to_email ?? ""),
    companyName: String(r.company_name ?? DEFAULT_SETTINGS.companyName),
    companyAddress: String(r.company_address ?? ""),
    companyPhone: String(r.company_phone ?? ""),
    emailSignatureText: String(r.email_signature_text ?? DEFAULT_SETTINGS.emailSignatureText),
    unsubscribeFooterText: String(
      r.unsubscribe_footer_text ?? DEFAULT_SETTINGS.unsubscribeFooterText,
    ),
    allowFinancialDataInAi: Boolean(r.allow_financial_data_in_ai),
    autoSendDefault: Boolean(r.auto_send_default),
    publicBaseUrl: String(r.public_base_url ?? ""),
    updatedAt: asIsoTs(r.updated_at),
  }
}

export async function updateSettings(
  sql: SqlClient,
  patch: Partial<EmailSettings>,
): Promise<EmailSettings> {
  const current = await fetchSettings(sql)
  const next: EmailSettings = {
    ...current,
    ...patch,
  }
  await sql`
    INSERT INTO email_settings (
      id, daily_send_limit, cooldown_days, send_delay_ms,
      sender_name, reply_to_email, company_name, company_address, company_phone,
      email_signature_text, unsubscribe_footer_text,
      allow_financial_data_in_ai, auto_send_default, public_base_url, updated_at
    ) VALUES (
      1, ${next.dailySendLimit}, ${next.cooldownDays}, ${next.sendDelayMs},
      ${next.senderName}, ${next.replyToEmail}, ${next.companyName},
      ${next.companyAddress}, ${next.companyPhone},
      ${next.emailSignatureText}, ${next.unsubscribeFooterText},
      ${next.allowFinancialDataInAi}, ${next.autoSendDefault}, ${next.publicBaseUrl}, now()
    )
    ON CONFLICT (id) DO UPDATE SET
      daily_send_limit = EXCLUDED.daily_send_limit,
      cooldown_days = EXCLUDED.cooldown_days,
      send_delay_ms = EXCLUDED.send_delay_ms,
      sender_name = EXCLUDED.sender_name,
      reply_to_email = EXCLUDED.reply_to_email,
      company_name = EXCLUDED.company_name,
      company_address = EXCLUDED.company_address,
      company_phone = EXCLUDED.company_phone,
      email_signature_text = EXCLUDED.email_signature_text,
      unsubscribe_footer_text = EXCLUDED.unsubscribe_footer_text,
      allow_financial_data_in_ai = EXCLUDED.allow_financial_data_in_ai,
      auto_send_default = EXCLUDED.auto_send_default,
      public_base_url = EXCLUDED.public_base_url,
      updated_at = now()
  `
  return fetchSettings(sql)
}

// ---------------------------------------------------------------------------
// email_templates
// ---------------------------------------------------------------------------

export async function fetchTemplates(sql: SqlClient): Promise<EmailTemplate[]> {
  const rows = (await sql`
    SELECT * FROM email_templates WHERE active = true ORDER BY created_at ASC, name ASC
  `) as Record<string, unknown>[]
  return rows.map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    category: String(r.category) as EmailTemplate["category"],
    targetSegment: String(r.target_segment),
    defaultTone: String(r.default_tone) as EmailTone,
    subjectTemplate: String(r.subject_template ?? ""),
    bodyInstructions: String(r.body_instructions ?? ""),
    isMarketing: Boolean(r.is_marketing),
    active: Boolean(r.active),
  }))
}

// ---------------------------------------------------------------------------
// email_unsubscribes
// ---------------------------------------------------------------------------

export async function fetchUnsubscribedSet(sql: SqlClient): Promise<Set<string>> {
  const rows = (await sql`SELECT normalized_email FROM email_unsubscribes`) as Record<
    string,
    unknown
  >[]
  return new Set(rows.map((r) => normalizeEmail(String(r.normalized_email))))
}

export async function fetchUnsubscribes(sql: SqlClient): Promise<UnsubscribeEntry[]> {
  const rows = (await sql`
    SELECT id, normalized_email, customer_id, source, reason, created_at
    FROM email_unsubscribes
    ORDER BY created_at DESC
    LIMIT 500
  `) as Record<string, unknown>[]
  return rows.map((r) => ({
    id: Number(r.id),
    normalizedEmail: String(r.normalized_email),
    customerId: r.customer_id ? String(r.customer_id) : null,
    source: String(r.source) as "one_click_link" | "manual",
    reason: String(r.reason ?? ""),
    createdAt: asIsoTs(r.created_at),
  }))
}

export async function addUnsubscribe(
  sql: SqlClient,
  input: {
    email: string
    customerId?: string | null
    source: "one_click_link" | "manual"
    reason?: string
  },
): Promise<void> {
  const normalized = normalizeEmail(input.email)
  await sql`
    INSERT INTO email_unsubscribes (normalized_email, customer_id, source, reason)
    VALUES (${normalized}, ${input.customerId ?? null}, ${input.source}, ${(input.reason ?? "").slice(0, 300)})
    ON CONFLICT (normalized_email) DO NOTHING
  `
  await insertEmailLog(sql, {
    customerId: input.customerId ?? null,
    recipientEmail: normalized,
    subject: "",
    templateSlug: "",
    provider: "dry_run",
    status: "unsubscribed",
    reason: input.source === "one_click_link" ? "One-click unsubscribe link" : input.reason || "Manual opt-out",
  })
}

// ---------------------------------------------------------------------------
// email_contacts (isolated Excel import storage)
// ---------------------------------------------------------------------------

export async function upsertEmailContacts(
  sql: SqlClient,
  entries: { customerId: string; email: string; notes?: string }[],
  meta: { userId: string; importBatchId: string },
): Promise<number> {
  let saved = 0
  for (const item of entries) {
    const email = item.email.trim()
    const normalized = normalizeEmail(email)
    await sql`
      INSERT INTO email_contacts (
        customer_id, email, normalized_email, source, verified, import_batch_id, notes, updated_by, updated_at
      ) VALUES (
        ${item.customerId}, ${email}, ${normalized}, 'excel_import', false,
        ${meta.importBatchId}, ${(item.notes ?? "").slice(0, 500)}, ${meta.userId}, now()
      )
      ON CONFLICT (customer_id) DO UPDATE SET
        email = EXCLUDED.email,
        normalized_email = EXCLUDED.normalized_email,
        source = 'excel_import',
        import_batch_id = EXCLUDED.import_batch_id,
        notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE email_contacts.notes END,
        updated_by = EXCLUDED.updated_by,
        updated_at = now()
    `
    saved++
  }
  return saved
}

// ---------------------------------------------------------------------------
// email_campaigns, email_queue, email_logs
// ---------------------------------------------------------------------------

export async function fetchLastSentByCustomer(sql: SqlClient): Promise<Map<string, string>> {
  const rows = (await sql`
    SELECT customer_id, max(sent_at) AS last_sent_at
    FROM email_queue
    WHERE status = 'sent' AND sent_at IS NOT NULL
    GROUP BY customer_id
  `) as Record<string, unknown>[]
  const map = new Map<string, string>()
  for (const r of rows) {
    if (r.last_sent_at) map.set(String(r.customer_id), asIsoTs(r.last_sent_at))
  }
  return map
}

export async function fetchSentTemplateCustomerKeys(sql: SqlClient): Promise<Set<string>> {
  const rows = (await sql`
    SELECT DISTINCT t.slug, q.customer_id
    FROM email_queue q
    JOIN email_templates t ON t.id = q.template_id
    WHERE q.status = 'sent'
  `) as Record<string, unknown>[]
  return new Set(rows.map((r) => `${String(r.slug)}:${String(r.customer_id)}`))
}

export async function countSentTodayIst(sql: SqlClient, todayIst: string): Promise<number> {
  const startIso = istStartOfDayIso(todayIst)
  const rows = (await sql`
    SELECT count(*)::int AS cnt
    FROM email_logs
    WHERE status = 'sent' AND created_at >= ${startIso}
  `) as Record<string, unknown>[]
  return Number(rows[0]?.cnt ?? 0)
}

export async function fetchQueueCounts(sql: SqlClient) {
  const rows = (await sql`
    SELECT status, count(*)::int AS cnt
    FROM email_queue
    GROUP BY status
  `) as Record<string, unknown>[]
  const map: Record<string, number> = {}
  for (const r of rows) map[String(r.status)] = Number(r.cnt ?? 0)
  return {
    pendingApproval: map.pending_approval ?? 0,
    approved: map.approved ?? 0,
    sent: map.sent ?? 0,
    failed: map.failed ?? 0,
    skipped: map.skipped ?? 0,
    rejected: map.rejected ?? 0,
  }
}

export async function fetchRecentCampaigns(sql: SqlClient, limit = 10): Promise<EmailCampaign[]> {
  const rows = (await sql`
    SELECT
      c.*,
      t.name AS template_name,
      count(q.id)::int AS total_cnt,
      count(q.id) FILTER (WHERE q.status = 'pending_approval')::int AS pending_cnt,
      count(q.id) FILTER (WHERE q.status = 'approved')::int AS approved_cnt,
      count(q.id) FILTER (WHERE q.status = 'sent')::int AS sent_cnt,
      count(q.id) FILTER (WHERE q.status = 'failed')::int AS failed_cnt,
      count(q.id) FILTER (WHERE q.status = 'skipped')::int AS skipped_cnt,
      count(q.id) FILTER (WHERE q.status = 'rejected')::int AS rejected_cnt
    FROM email_campaigns c
    LEFT JOIN email_templates t ON t.id = c.template_id
    LEFT JOIN email_queue q ON q.campaign_id = c.id
    GROUP BY c.id, t.name
    ORDER BY c.created_at DESC
    LIMIT ${limit}
  `) as Record<string, unknown>[]

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    templateId: r.template_id ? String(r.template_id) : null,
    templateName: r.template_name ? String(r.template_name) : undefined,
    segmentFilter: String(r.segment_filter),
    occasion: String(r.occasion ?? ""),
    tone: String(r.tone) as EmailTone,
    customInstructions: String(r.custom_instructions ?? ""),
    autoSend: Boolean(r.auto_send),
    includeFinancials: Boolean(r.include_financials),
    status: String(r.status) as EmailCampaign["status"],
    createdAt: asIsoTs(r.created_at),
    counts: {
      total: Number(r.total_cnt ?? 0),
      pendingApproval: Number(r.pending_cnt ?? 0),
      approved: Number(r.approved_cnt ?? 0),
      sent: Number(r.sent_cnt ?? 0),
      failed: Number(r.failed_cnt ?? 0),
      skipped: Number(r.skipped_cnt ?? 0),
      rejected: Number(r.rejected_cnt ?? 0),
    },
  }))
}

export async function fetchQueueItems(
  sql: SqlClient,
  filter: { status?: string; campaignId?: string; limit?: number } = {},
): Promise<EmailQueueItem[]> {
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 500)
  const status = filter.status && filter.status !== "all" ? filter.status : null
  const campaignId = filter.campaignId || null

  const rows = (await sql`
    SELECT q.*, c.name AS campaign_name, t.slug AS template_slug
    FROM email_queue q
    LEFT JOIN email_campaigns c ON c.id = q.campaign_id
    LEFT JOIN email_templates t ON t.id = q.template_id
    WHERE (${status}::text IS NULL OR q.status = ${status})
      AND (${campaignId}::text IS NULL OR q.campaign_id = ${campaignId})
    ORDER BY
      CASE q.status
        WHEN 'pending_approval' THEN 1
        WHEN 'approved' THEN 2
        WHEN 'failed' THEN 3
        WHEN 'sending' THEN 4
        WHEN 'sent' THEN 5
        WHEN 'skipped' THEN 6
        ELSE 7
      END,
      q.created_at DESC
    LIMIT ${limit}
  `) as Record<string, unknown>[]

  return rows.map((r) => ({
    id: String(r.id),
    campaignId: String(r.campaign_id),
    campaignName: r.campaign_name ? String(r.campaign_name) : undefined,
    customerId: String(r.customer_id),
    recipientEmail: String(r.recipient_email),
    recipientName: String(r.recipient_name ?? ""),
    segment: String(r.segment ?? ""),
    templateId: r.template_id ? String(r.template_id) : null,
    templateSlug: r.template_slug ? String(r.template_slug) : undefined,
    subject: String(r.subject),
    bodyHtml: String(r.body_html),
    bodyText: String(r.body_text),
    isMarketing: Boolean(r.is_marketing),
    status: String(r.status) as QueueStatus,
    suppressionReason: r.suppression_reason ? String(r.suppression_reason) : null,
    scheduledFor: asIsoDate(r.scheduled_for) ?? "",
    attempts: Number(r.attempts ?? 0),
    lastError: r.last_error ? String(r.last_error) : null,
    approvedAt: r.approved_at ? asIsoTs(r.approved_at) : null,
    sentAt: r.sent_at ? asIsoTs(r.sent_at) : null,
    createdAt: asIsoTs(r.created_at),
  }))
}

export async function insertEmailLog(
  sql: SqlClient,
  entry: {
    queueId?: string | null
    campaignId?: string | null
    customerId?: string | null
    recipientEmail: string
    subject: string
    templateSlug: string
    provider: EmailProviderName
    providerMessageId?: string | null
    status: LogStatus
    reason?: string | null
    errorMessage?: string | null
  },
): Promise<void> {
  await sql`
    INSERT INTO email_logs (
      queue_id, campaign_id, customer_id, recipient_email, subject,
      template_slug, provider, provider_message_id, status, reason, error_message
    ) VALUES (
      ${entry.queueId ?? null}, ${entry.campaignId ?? null}, ${entry.customerId ?? null},
      ${entry.recipientEmail}, ${entry.subject.slice(0, 200)}, ${entry.templateSlug},
      ${entry.provider}, ${entry.providerMessageId ?? null}, ${entry.status},
      ${entry.reason ?? null}, ${entry.errorMessage ? entry.errorMessage.slice(0, 600) : null}
    )
  `
}

export async function fetchEmailLogs(
  sql: SqlClient,
  filter: { status?: string; limit?: number } = {},
): Promise<EmailLogItem[]> {
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 500)
  const status = filter.status && filter.status !== "all" ? filter.status : null
  const rows = (await sql`
    SELECT *
    FROM email_logs
    WHERE (${status}::text IS NULL OR status = ${status})
    ORDER BY created_at DESC
    LIMIT ${limit}
  `) as Record<string, unknown>[]
  return rows.map((r) => ({
    id: Number(r.id),
    queueId: r.queue_id ? String(r.queue_id) : null,
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    customerId: r.customer_id ? String(r.customer_id) : null,
    recipientEmail: String(r.recipient_email),
    subject: String(r.subject ?? ""),
    templateSlug: String(r.template_slug ?? ""),
    provider: String(r.provider) as EmailProviderName,
    providerMessageId: r.provider_message_id ? String(r.provider_message_id) : null,
    status: String(r.status) as LogStatus,
    reason: r.reason ? String(r.reason) : null,
    errorMessage: r.error_message ? String(r.error_message) : null,
    createdAt: asIsoTs(r.created_at),
  }))
}
