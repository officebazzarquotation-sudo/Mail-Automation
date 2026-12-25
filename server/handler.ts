import crypto from "node:crypto"
import { URL } from "node:url"
import type { IncomingMessage, ServerResponse } from "node:http"
import { z } from "zod"
import { businessToday, financialYear, fyLabel } from "../src/domain/dates"
import {
  checkDeduplicationAndCooldown,
  isValidEmail,
  normalizeEmail,
  sanitizeEmailHtml,
} from "../src/domain/email-safety"
import { previewExcelEmailImport } from "../src/domain/excel-import"
import { buildSegmentedCustomers } from "../src/domain/segments"
import type { DashboardSummary, EmailTone, SegmentKey } from "../src/domain/types"
import {
  clearSessionCookie,
  generateSessionToken,
  hashSessionToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  sessionExpiresAt,
  setSessionCookie,
  verifyCronSecret,
  verifyPassword,
} from "./auth"
import {
  addUnsubscribe,
  countSentTodayIst,
  createDb,
  createEmailSession,
  deleteEmailSession,
  fetchCustomerLookupForImport,
  fetchCustomerRecordsReadOnly,
  fetchEmailLogs,
  fetchInvoiceCoverageThrough,
  fetchLastSentByCustomer,
  fetchQueueCounts,
  fetchQueueItems,
  fetchRecentCampaigns,
  fetchSentTemplateCustomerKeys,
  fetchSettings,
  fetchTemplates,
  fetchUnsubscribedSet,
  fetchUnsubscribes,
  getEmailUserByEmail,
  getSessionUser,
  insertEmailLog,
  updateSettings,
  upsertEmailContacts,
} from "./db"
import { buildProviderStatus, readServerConfig } from "./env"
import { generateEmailWithGemini } from "./gemini"
import { createEmailSender, renderOutboundEmail } from "./mailer"
import { processApprovedQueue } from "./queue-processor"
import { verifyUnsubscribeToken } from "./unsubscribe"

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.end(JSON.stringify(body))
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.statusCode = status
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")
  res.end(html)
}

async function readJsonBody(req: IncomingMessage, maxBytes = 2_000_000): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw new Error("Request body too large.")
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString("utf8").trim()
  if (!text) return {}
  return JSON.parse(text)
}

function formatInrFromPaise(paise: number | null): string | undefined {
  if (paise === null || !Number.isFinite(paise)) return undefined
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100)
}

function interpolatePlaceholders(
  text: string,
  vars: Record<string, string>,
): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? "")
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  rawPath: string,
): Promise<void> {
  const cfg = readServerConfig()
  const method = (req.method ?? "GET").toUpperCase()
  const parsedUrl = new URL(req.url ?? "/", "https://localhost")
  const route = rawPath.startsWith("/") ? rawPath : `/${rawPath}`

  try {
    // Public health check (no secrets)
    if (route === "/health" && method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        service: "ob-mail-automation",
        databaseConfigured: Boolean(cfg.databaseUrl),
        providerStatus: buildProviderStatus(cfg),
      })
    }

    // Require DATABASE_URL for all DB-backed routes
    if (!cfg.databaseUrl) {
      return sendJson(res, 503, {
        error: "DATABASE_URL is not configured yet. Add it to .env.local or Vercel Environment Variables.",
      })
    }

    const sql = createDb(cfg.databaseUrl)

    // -----------------------------------------------------------------------
    // Public Signed One-Click Unsubscribe Endpoint (GET confirmation + RFC 8058 POST)
    // -----------------------------------------------------------------------
    if (route === "/unsubscribe" && (method === "GET" || method === "POST")) {
      const token = parsedUrl.searchParams.get("token") ?? ""
      const verified = verifyUnsubscribeToken(token, cfg.unsubscribeSecret)
      if (!verified.valid) {
        if (method === "POST") return sendJson(res, 400, { error: verified.reason })
        return sendHtml(
          res,
          400,
          `<!doctype html><html><body style="font-family:Inter,sans-serif;background:#0e1726;color:#e7eefb;padding:48px 16px;text-align:center;"><h2>Invalid or expired unsubscribe link</h2><p style="color:#abbbd1;">${verified.reason}</p></body></html>`,
        )
      }

      await addUnsubscribe(sql, {
        email: verified.payload.email,
        customerId: verified.payload.customerId,
        source: "one_click_link",
        reason: "Clicked one-click unsubscribe link",
      })

      if (method === "POST") {
        return sendJson(res, 200, { ok: true, unsubscribed: true })
      }
      return sendHtml(
        res,
        200,
        `<!doctype html><html><body style="font-family:Inter,sans-serif;background:#0e1726;color:#e7eefb;padding:48px 16px;"><div style="max-width:440px;margin:0 auto;background:#141f30;border:1px solid #2b3a50;border-radius:12px;padding:28px;text-align:center;"><h2 style="margin:0 0 10px;">You are unsubscribed</h2><p style="color:#abbbd1;font-size:14px;line-height:1.5;margin:0;">We have added <strong>${verified.payload.email}</strong> to our suppression list. You will not receive further marketing or wishes emails from us.</p></div></body></html>`,
      )
    }

    // -----------------------------------------------------------------------
    // Cron Endpoint (protected by CRON_SECRET, no user cookie needed)
    // -----------------------------------------------------------------------
    if (route === "/cron/send-queue" && (method === "POST" || method === "GET")) {
      const authHeader = req.headers.authorization
      if (!verifyCronSecret(authHeader, cfg.cronSecret)) {
        return sendJson(res, 401, { error: "Unauthorized cron invocation." })
      }
      const result = await processApprovedQueue(sql, cfg, { batchCap: 15 })
      return sendJson(res, 200, result)
    }

    // -----------------------------------------------------------------------
    // Auth Endpoints
    // -----------------------------------------------------------------------
    if (route === "/auth/login" && method === "POST") {
      const body = z
        .object({
          email: z.string().email(),
          password: z.string().min(1),
        })
        .parse(await readJsonBody(req))

      const user = await getEmailUserByEmail(sql, body.email)
      if (!user || !user.active || !verifyPassword(body.password, user.passwordHash)) {
        return sendJson(res, 401, { error: "Invalid email or password." })
      }
      const token = generateSessionToken()
      const expiresAt = sessionExpiresAt()
      await createEmailSession(sql, {
        tokenHash: hashSessionToken(token),
        userId: user.id,
        userAgent: String(req.headers["user-agent"] ?? ""),
        expiresAt,
      })
      setSessionCookie(res, token, expiresAt, cfg.isProd)
      return sendJson(res, 200, {
        user: { id: user.id, email: user.email, name: user.name, role: user.role },
      })
    }

    if (route === "/auth/logout" && method === "POST") {
      const cookies = parseCookies(req)
      const token = cookies[SESSION_COOKIE_NAME]
      if (token) {
        await deleteEmailSession(sql, hashSessionToken(token)).catch(() => undefined)
      }
      clearSessionCookie(res, cfg.isProd)
      return sendJson(res, 200, { ok: true })
    }

    // Authenticate remaining routes
    const cookies = parseCookies(req)
    const sessionToken = cookies[SESSION_COOKIE_NAME]
    const currentUser = sessionToken
      ? await getSessionUser(sql, hashSessionToken(sessionToken))
      : null

    if (route === "/auth/me" && method === "GET") {
      if (!currentUser) return sendJson(res, 401, { error: "Not authenticated." })
      return sendJson(res, 200, {
        user: currentUser,
        providerStatus: buildProviderStatus(cfg),
      })
    }

    if (!currentUser) {
      return sendJson(res, 401, { error: "Authentication required." })
    }

    // -----------------------------------------------------------------------
    // Dashboard Summary
    // -----------------------------------------------------------------------
    if (route === "/dashboard" && method === "GET") {
      const todayIst = businessToday()
      const [
        coverageThrough,
        records,
        unsubscribed,
        settings,
        queueCounts,
        sentToday,
        recentCampaigns,
      ] = await Promise.all([
        fetchInvoiceCoverageThrough(sql),
        fetchCustomerRecordsReadOnly(sql),
        fetchUnsubscribedSet(sql),
        fetchSettings(sql),
        fetchQueueCounts(sql),
        countSentTodayIst(sql, todayIst),
        fetchRecentCampaigns(sql, 8),
      ])

      const segmented = buildSegmentedCustomers(records, {
        todayIst,
        coverageThrough,
        unsubscribedEmails: unsubscribed,
      })

      const segmentCounts: Record<SegmentKey, number> = {
        grace_period: 0,
        current_fy_overdue: 0,
        reactivation: 0,
        repeat_development: 0,
        new_business: 0,
        active: 0,
      }
      for (const c of segmented) {
        if (c.segment in segmentCounts) {
          segmentCounts[c.segment as SegmentKey]++
        }
      }

      const summary: DashboardSummary = {
        todayIst,
        coverageThrough,
        currentFyLabel: fyLabel(financialYear(todayIst)),
        totalCustomers: segmented.length,
        customersWithEmail: segmented.filter((c) => Boolean(c.effectiveEmail)).length,
        suppressedCount: segmented.filter((c) => c.suppressed).length,
        unsubscribedCount: unsubscribed.size,
        pendingApprovalCount: queueCounts.pendingApproval,
        approvedQueueCount: queueCounts.approved,
        sentTodayCount: sentToday,
        dailySendLimit: settings.dailySendLimit,
        failedCount: queueCounts.failed,
        segmentCounts,
        recentCampaigns,
        providerStatus: buildProviderStatus(cfg),
      }
      return sendJson(res, 200, summary)
    }

    // -----------------------------------------------------------------------
    // Audience / Segments
    // -----------------------------------------------------------------------
    if (route === "/audience" && method === "GET") {
      const todayIst = businessToday()
      const [coverageThrough, records, unsubscribed, lastSentMap] = await Promise.all([
        fetchInvoiceCoverageThrough(sql),
        fetchCustomerRecordsReadOnly(sql),
        fetchUnsubscribedSet(sql),
        fetchLastSentByCustomer(sql),
      ])
      const segmented = buildSegmentedCustomers(records, {
        todayIst,
        coverageThrough,
        unsubscribedEmails: unsubscribed,
        lastSentByCustomer: lastSentMap,
      })

      const segmentParam = parsedUrl.searchParams.get("segment") ?? "all"
      const emailParam = parsedUrl.searchParams.get("email") ?? "all"
      const verificationParam = parsedUrl.searchParams.get("verification") ?? "all"
      const suppressionParam = parsedUrl.searchParams.get("suppression") ?? "all"
      const search = (parsedUrl.searchParams.get("search") ?? "").trim().toLowerCase()

      const counts: Record<string, number> = { all: segmented.length }
      for (const c of segmented) {
        counts[c.segment] = (counts[c.segment] ?? 0) + 1
      }

      const filtered = segmented.filter((c) => {
        if (segmentParam !== "all" && c.segment !== segmentParam) return false
        if (emailParam === "has_email" && !c.effectiveEmail) return false
        if (emailParam === "no_email" && c.effectiveEmail) return false
        if (verificationParam !== "all" && c.verificationStatus !== verificationParam) return false
        if (suppressionParam === "eligible" && c.suppressed) return false
        if (suppressionParam === "suppressed" && !c.suppressed) return false
        if (suppressionParam === "unsubscribed" && !c.isUnsubscribed) return false
        if (search) {
          const hay = `${c.name} ${c.city} ${c.effectiveEmail}`.toLowerCase()
          if (!hay.includes(search)) return false
        }
        return true
      })

      return sendJson(res, 200, {
        todayIst,
        coverageThrough,
        counts,
        customers: filtered,
      })
    }

    // -----------------------------------------------------------------------
    // Templates
    // -----------------------------------------------------------------------
    if (route === "/templates" && method === "GET") {
      const templates = await fetchTemplates(sql)
      return sendJson(res, 200, { templates })
    }

    // -----------------------------------------------------------------------
    // AI Draft Generation (Gemini API)
    // -----------------------------------------------------------------------
    if (route === "/compose/generate" && method === "POST") {
      const body = z
        .object({
          templateId: z.string().min(1),
          segment: z.string().default("all"),
          customerId: z.string().optional(),
          occasion: z.string().max(120).default(""),
          tone: z.enum(["warm_professional", "friendly", "formal", "concise", "festive"]),
          customInstructions: z.string().max(1500).default(""),
          includeFinancials: z.boolean().default(false),
        })
        .parse(await readJsonBody(req))

      const [templates, settings, records, coverageThrough, unsubscribed] = await Promise.all([
        fetchTemplates(sql),
        fetchSettings(sql),
        fetchCustomerRecordsReadOnly(sql),
        fetchInvoiceCoverageThrough(sql),
        fetchUnsubscribedSet(sql),
      ])
      const template = templates.find((t) => t.id === body.templateId)
      if (!template) return sendJson(res, 404, { error: "Template not found." })

      const todayIst = businessToday()
      const segmented = buildSegmentedCustomers(records, {
        todayIst,
        coverageThrough,
        unsubscribedEmails: unsubscribed,
      })

      const targetCustomer =
        (body.customerId ? segmented.find((c) => c.id === body.customerId) : undefined) ??
        (body.segment !== "all" ? segmented.find((c) => c.segment === body.segment) : undefined) ??
        segmented[0]

      const rawCustomerRecord = targetCustomer
        ? records.find((r) => r.id === targetCustomer.id)
        : undefined

      const placeholderVars = {
        customer_name: targetCustomer?.name ?? "Valued Customer",
        company_name: settings.companyName,
        occasion: body.occasion || "Festival",
      }

      const draft = await generateEmailWithGemini(
        {
          templateName: template.name,
          templateInstructions: template.bodyInstructions,
          subjectTemplate: interpolatePlaceholders(template.subjectTemplate, placeholderVars),
          tone: body.tone,
          occasion: body.occasion,
          customInstructions: body.customInstructions,
          customer: targetCustomer ?? {
            name: "Valued Customer",
            city: "",
            segment: "active",
            distinctPurchaseDates: 3,
            lastPurchaseDate: null,
            daysSinceLastPurchase: null,
            medianCycleDays: null,
            expectedPurchaseDate: null,
            daysPastExpected: 0,
            recentProductNames: [],
          },
          settings,
          includeFinancials: body.includeFinancials,
          financialSummary:
            settings.allowFinancialDataInAi && body.includeFinancials && rawCustomerRecord
              ? {
                  lastAmountInr: formatInrFromPaise(rawCustomerRecord.lastAmountPaise),
                  totalAmountInr: formatInrFromPaise(rawCustomerRecord.totalAmountPaise),
                }
              : null,
        },
        { apiKey: cfg.geminiApiKey, model: cfg.geminiModel },
      )

      return sendJson(res, 200, {
        draft,
        sampleCustomer: targetCustomer ? { id: targetCustomer.id, name: targetCustomer.name } : null,
      })
    }

    // -----------------------------------------------------------------------
    // Send Test Email to Owner (Dry-Run Safety Check)
    // -----------------------------------------------------------------------
    if (route === "/compose/test-send" && method === "POST") {
      const body = z
        .object({
          to: z.string().email().optional(),
          subject: z.string().min(1).max(200),
          bodyHtml: z.string().min(1).max(50_000),
          bodyText: z.string().max(50_000).optional(),
          isMarketing: z.boolean().default(true),
        })
        .parse(await readJsonBody(req))

      const toEmail = normalizeEmail(body.to || currentUser.email)
      if (!isValidEmail(toEmail)) {
        return sendJson(res, 400, { error: "Invalid recipient email address." })
      }

      const sender = createEmailSender(cfg)
      if (!sender.isConfigured()) {
        return sendJson(res, 503, {
          error: `Email provider "${sender.name}" is not configured. Check ZOHO_EMAIL and ZOHO_APP_PASSWORD.`,
        })
      }

      const settings = await fetchSettings(sql)
      const rendered = renderOutboundEmail({
        bodyHtml: sanitizeEmailHtml(body.bodyHtml),
        bodyText: body.bodyText?.trim() || body.bodyHtml.replace(/<[^>]+>/g, " ").trim(),
        recipientEmail: toEmail,
        isMarketing: body.isMarketing,
        settings,
        publicBaseUrlFallback: cfg.publicBaseUrl,
        unsubscribeSecret: cfg.unsubscribeSecret,
      })

      const result = await sender.send({
        to: toEmail,
        fromName: settings.senderName || cfg.zohoFromName,
        replyTo: settings.replyToEmail || cfg.zohoEmail,
        subject: `[TEST] ${body.subject}`,
        html: rendered.html,
        text: rendered.text,
        headers: rendered.headers,
      })

      await insertEmailLog(sql, {
        recipientEmail: toEmail,
        subject: `[TEST] ${body.subject}`,
        templateSlug: "test-send",
        provider: result.provider,
        providerMessageId: result.messageId,
        status: "test_sent",
      })

      return sendJson(res, 200, { ok: true, to: toEmail, messageId: result.messageId })
    }

    // -----------------------------------------------------------------------
    // Queue Campaign (Preview & Approve ON by default)
    // -----------------------------------------------------------------------
    if (route === "/campaigns" && method === "GET") {
      const campaigns = await fetchRecentCampaigns(sql, 50)
      return sendJson(res, 200, { campaigns })
    }

    if (route === "/campaigns" && method === "POST") {
      const body = z
        .object({
          name: z.string().min(1).max(120),
          templateId: z.string().min(1),
          segmentFilter: z.string().default("all"),
          customerIds: z.array(z.string()).optional(),
          occasion: z.string().max(120).default(""),
          tone: z.enum(["warm_professional", "friendly", "formal", "concise", "festive"]),
          customInstructions: z.string().max(1500).default(""),
          subject: z.string().min(1).max(200),
          bodyHtml: z.string().min(1).max(50_000),
          bodyText: z.string().max(50_000).default(""),
          autoSend: z.boolean().default(false),
          includeFinancials: z.boolean().default(false),
        })
        .parse(await readJsonBody(req))

      const todayIst = businessToday()
      const [
        templates,
        settings,
        records,
        coverageThrough,
        unsubscribed,
        lastSentMap,
        sentTemplateKeys,
      ] = await Promise.all([
        fetchTemplates(sql),
        fetchSettings(sql),
        fetchCustomerRecordsReadOnly(sql),
        fetchInvoiceCoverageThrough(sql),
        fetchUnsubscribedSet(sql),
        fetchLastSentByCustomer(sql),
        fetchSentTemplateCustomerKeys(sql),
      ])

      const template = templates.find((t) => t.id === body.templateId)
      if (!template) return sendJson(res, 404, { error: "Template not found." })

      const segmented = buildSegmentedCustomers(records, {
        todayIst,
        coverageThrough,
        unsubscribedEmails: unsubscribed,
        lastSentByCustomer: lastSentMap,
      })

      const explicitIds = body.customerIds && body.customerIds.length > 0 ? new Set(body.customerIds) : null
      const targets = segmented.filter((c) => {
        if (explicitIds) return explicitIds.has(c.id)
        if (body.segmentFilter === "all") return c.segment !== "repeat_recent"
        // New Business rule: only include verified contacts unless manually selected
        if (body.segmentFilter === "new_business") {
          return c.segment === "new_business" && c.verificationStatus === "verified"
        }
        return c.segment === body.segmentFilter
      })

      const campaignId = `cmp-${crypto.randomUUID().slice(0, 12)}`
      const initialStatus = body.autoSend ? "approved" : "pending_approval"

      await sql`
        INSERT INTO email_campaigns (
          id, name, template_id, segment_filter, occasion, tone,
          custom_instructions, auto_send, include_financials, status, created_by
        ) VALUES (
          ${campaignId}, ${body.name.trim()}, ${template.id}, ${body.segmentFilter},
          ${body.occasion.trim()}, ${body.tone as EmailTone}, ${body.customInstructions.trim()},
          ${body.autoSend}, ${Boolean(settings.allowFinancialDataInAi && body.includeFinancials)},
          'queued', ${currentUser.id}
        )
      `

      let queuedCount = 0
      let skippedCount = 0
      const cleanHtmlTemplate = sanitizeEmailHtml(body.bodyHtml)
      const cleanTextTemplate =
        body.bodyText.trim() || cleanHtmlTemplate.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()

      for (const customer of targets) {
        const dedupe = checkDeduplicationAndCooldown({
          customerId: customer.id,
          templateSlug: template.slug,
          cooldownDays: settings.cooldownDays,
          todayIst,
          sentTemplateCustomerKeys: sentTemplateKeys,
          lastSentAtIso: customer.lastEmailSentAt,
        })

        const skipReason = customer.suppressed
          ? customer.suppressionReasons.join("; ")
          : !dedupe.allowed
            ? dedupe.reason
            : null

        const vars = {
          customer_name: customer.name,
          city: customer.city,
          company_name: settings.companyName,
          occasion: body.occasion || "",
        }
        const subject = interpolatePlaceholders(body.subject, vars)
        const html = interpolatePlaceholders(cleanHtmlTemplate, vars)
        const text = interpolatePlaceholders(cleanTextTemplate, vars)
        const queueId = `q-${crypto.randomUUID().slice(0, 12)}`

        await sql`
          INSERT INTO email_queue (
            id, campaign_id, customer_id, recipient_email, recipient_name,
            segment, template_id, subject, body_html, body_text,
            is_marketing, status, suppression_reason, scheduled_for,
            approved_by, approved_at
          ) VALUES (
            ${queueId}, ${campaignId}, ${customer.id}, ${customer.effectiveEmail || ""},
            ${customer.name}, ${customer.segment}, ${template.id},
            ${subject}, ${html}, ${text}, ${template.isMarketing},
            ${skipReason ? "skipped" : initialStatus}, ${skipReason}, ${todayIst},
            ${!skipReason && body.autoSend ? currentUser.id : null},
            ${!skipReason && body.autoSend ? new Date().toISOString() : null}
          )
          ON CONFLICT (campaign_id, customer_id) DO NOTHING
        `

        if (skipReason) {
          skippedCount++
          await insertEmailLog(sql, {
            queueId,
            campaignId,
            customerId: customer.id,
            recipientEmail: customer.effectiveEmail || "(missing)",
            subject,
            templateSlug: template.slug,
            provider: cfg.emailProvider,
            status: "skipped",
            reason: skipReason,
          })
        } else {
          queuedCount++
        }
      }

      return sendJson(res, 201, {
        campaignId,
        queuedCount,
        skippedCount,
        status: initialStatus,
      })
    }

    // -----------------------------------------------------------------------
    // Approval Queue Actions
    // -----------------------------------------------------------------------
    if (route === "/queue" && method === "GET") {
      const items = await fetchQueueItems(sql, {
        status: parsedUrl.searchParams.get("status") ?? "all",
        campaignId: parsedUrl.searchParams.get("campaignId") ?? undefined,
        limit: Number(parsedUrl.searchParams.get("limit") ?? "200"),
      })
      return sendJson(res, 200, { items })
    }

    if (route === "/queue/approve-all" && method === "POST") {
      const body = z.object({ campaignId: z.string().optional() }).parse(await readJsonBody(req))
      const updated = (body.campaignId
        ? await sql`
            UPDATE email_queue
            SET status = 'approved', approved_by = ${currentUser.id}, approved_at = now(), updated_at = now()
            WHERE status = 'pending_approval' AND campaign_id = ${body.campaignId}
            RETURNING id
          `
        : await sql`
            UPDATE email_queue
            SET status = 'approved', approved_by = ${currentUser.id}, approved_at = now(), updated_at = now()
            WHERE status = 'pending_approval'
            RETURNING id
          `) as Record<string, unknown>[]
      return sendJson(res, 200, { approvedCount: updated.length })
    }

    if (route === "/queue/process" && method === "POST") {
      const result = await processApprovedQueue(sql, cfg, { batchCap: 20 })
      return sendJson(res, 200, result)
    }

    const queueItemMatch = route.match(/^\/queue\/([^/]+)$/)
    if (queueItemMatch && method === "PATCH") {
      const id = queueItemMatch[1]
      const body = z
        .object({
          action: z.enum(["approve", "reject", "edit", "retry"]).optional(),
          subject: z.string().min(1).max(200).optional(),
          bodyHtml: z.string().min(1).max(50_000).optional(),
          bodyText: z.string().max(50_000).optional(),
        })
        .parse(await readJsonBody(req))

      if (body.action === "approve") {
        await sql`
          UPDATE email_queue
          SET status = 'approved', approved_by = ${currentUser.id}, approved_at = now(), updated_at = now()
          WHERE id = ${id} AND status IN ('pending_approval', 'rejected', 'failed')
        `
      } else if (body.action === "reject") {
        await sql`
          UPDATE email_queue
          SET status = 'rejected', updated_at = now()
          WHERE id = ${id} AND status IN ('pending_approval', 'approved')
        `
      } else if (body.action === "retry") {
        await sql`
          UPDATE email_queue
          SET status = 'approved', last_error = NULL, updated_at = now()
          WHERE id = ${id} AND status = 'failed'
        `
      } else if (body.subject || body.bodyHtml) {
        const cleanHtml = body.bodyHtml ? sanitizeEmailHtml(body.bodyHtml) : null
        await sql`
          UPDATE email_queue
          SET
            subject = COALESCE(${body.subject ?? null}, subject),
            body_html = COALESCE(${cleanHtml}, body_html),
            body_text = COALESCE(${body.bodyText ?? null}, body_text),
            updated_at = now()
          WHERE id = ${id} AND status IN ('pending_approval', 'approved', 'failed')
        `
      }
      return sendJson(res, 200, { ok: true })
    }

    // -----------------------------------------------------------------------
    // Sent Logs & Unsubscribes
    // -----------------------------------------------------------------------
    if (route === "/logs" && method === "GET") {
      const logs = await fetchEmailLogs(sql, {
        status: parsedUrl.searchParams.get("status") ?? "all",
        limit: Number(parsedUrl.searchParams.get("limit") ?? "200"),
      })
      return sendJson(res, 200, { logs })
    }

    if (route === "/unsubscribes" && method === "GET") {
      const entries = await fetchUnsubscribes(sql)
      return sendJson(res, 200, { entries })
    }

    if (route === "/unsubscribes" && method === "POST") {
      const body = z
        .object({
          email: z.string().email(),
          reason: z.string().max(300).default("Added manually by owner"),
        })
        .parse(await readJsonBody(req))
      await addUnsubscribe(sql, {
        email: body.email,
        source: "manual",
        reason: body.reason,
      })
      return sendJson(res, 201, { ok: true })
    }

    // -----------------------------------------------------------------------
    // Settings & Zoho SMTP Status Check
    // -----------------------------------------------------------------------
    if (route === "/settings" && method === "GET") {
      const settings = await fetchSettings(sql)
      return sendJson(res, 200, { settings, providerStatus: buildProviderStatus(cfg) })
    }

    if (route === "/settings" && method === "PUT") {
      const body = z
        .object({
          dailySendLimit: z.number().int().min(1).max(500).optional(),
          cooldownDays: z.number().int().min(0).max(180).optional(),
          sendDelayMs: z.number().int().min(250).max(30000).optional(),
          senderName: z.string().min(1).max(100).optional(),
          replyToEmail: z.string().max(150).optional(),
          companyName: z.string().min(1).max(100).optional(),
          companyAddress: z.string().max(300).optional(),
          companyPhone: z.string().max(60).optional(),
          emailSignatureText: z.string().max(800).optional(),
          unsubscribeFooterText: z.string().max(400).optional(),
          allowFinancialDataInAi: z.boolean().optional(),
          autoSendDefault: z.boolean().optional(),
          publicBaseUrl: z.string().max(250).optional(),
        })
        .parse(await readJsonBody(req))

      if (body.replyToEmail && !isValidEmail(body.replyToEmail)) {
        return sendJson(res, 400, { error: "Reply-To email format is invalid." })
      }
      const settings = await updateSettings(sql, body)
      return sendJson(res, 200, { settings, providerStatus: buildProviderStatus(cfg) })
    }

    if (route === "/settings/verify-smtp" && method === "POST") {
      const sender = createEmailSender(cfg)
      const result = await sender.verifyConnection()
      return sendJson(res, 200, { ...result, providerStatus: buildProviderStatus(cfg) })
    }

    // -----------------------------------------------------------------------
    // Safe Excel Email Contact Importer (writes to email_contacts ONLY)
    // -----------------------------------------------------------------------
    if (route === "/import/preview" && method === "POST") {
      const body = z
        .object({
          rows: z
            .array(
              z.object({
                customerName: z.string(),
                email: z.string(),
                notes: z.string().optional(),
              }),
            )
            .max(5000),
        })
        .parse(await readJsonBody(req))

      const customers = await fetchCustomerLookupForImport(sql)
      const preview = previewExcelEmailImport(body.rows, customers)
      const summary = {
        total: preview.length,
        matchedNew: preview.filter((r) => r.status === "matched_new").length,
        matchedUpdate: preview.filter((r) => r.status === "matched_update").length,
        unchanged: preview.filter((r) => r.status === "unchanged").length,
        invalidEmail: preview.filter((r) => r.status === "invalid_email").length,
        unmatched: preview.filter((r) => r.status === "unmatched").length,
        ambiguous: preview.filter((r) => r.status === "ambiguous").length,
        duplicateInFile: preview.filter((r) => r.status === "duplicate_in_file").length,
      }
      return sendJson(res, 200, { summary, rows: preview })
    }

    if (route === "/import/commit" && method === "POST") {
      const body = z
        .object({
          entries: z
            .array(
              z.object({
                customerId: z.string().min(1),
                email: z.string().email(),
                notes: z.string().optional(),
              }),
            )
            .max(5000),
        })
        .parse(await readJsonBody(req))

      const batchId = `imp-${crypto.randomUUID().slice(0, 10)}`
      const savedCount = await upsertEmailContacts(sql, body.entries, {
        userId: currentUser.id,
        importBatchId: batchId,
      })
      return sendJson(res, 200, { ok: true, batchId, savedCount })
    }

    return sendJson(res, 404, { error: `Unknown API route: ${method} ${route}` })
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendJson(res, 400, {
        error: "Invalid request payload.",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      })
    }
    const message = err instanceof Error ? err.message : "Internal server error"
    // Never log raw secrets or env objects
    console.error(`[API ERROR] ${method} ${route}:`, message)
    return sendJson(res, 500, { error: message })
  }
}
