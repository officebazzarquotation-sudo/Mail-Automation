import { businessToday } from "../src/domain/dates"
import {
  checkDeduplicationAndCooldown,
  evaluateSuppression,
  planRateLimitedBatch,
} from "../src/domain/email-safety"
import {
  countSentTodayIst,
  fetchCustomerRecordsReadOnly,
  fetchLastSentByCustomer,
  fetchQueueItems,
  fetchSentTemplateCustomerKeys,
  fetchSettings,
  fetchUnsubscribedSet,
  insertEmailLog,
  type SqlClient,
} from "./db"
import type { ServerConfig } from "./env"
import { createEmailSender, renderOutboundEmail } from "./mailer"

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface ProcessQueueResult {
  sent: number
  failed: number
  skipped: number
  deferred: number
  remainingQuota: number
  message: string
}

/**
 * Processes approved queued emails up to the daily Zoho Mail rate limit (default 30/day).
 * Re-checks hard suppression list, unsubscribes, and cooldown right before every send.
 */
export async function processApprovedQueue(
  sql: SqlClient,
  cfg: ServerConfig,
  options: { batchCap?: number } = {},
): Promise<ProcessQueueResult> {
  const sender = createEmailSender(cfg)
  if (!sender.isConfigured()) {
    return {
      sent: 0,
      failed: 0,
      skipped: 0,
      deferred: 0,
      remainingQuota: 0,
      message: `Email provider "${sender.name}" is not configured yet.`,
    }
  }

  const todayIst = businessToday()
  const [settings, sentToday, approvedItems, unsubscribed, customers, lastSentMap, sentTemplateKeys] =
    await Promise.all([
      fetchSettings(sql),
      countSentTodayIst(sql, todayIst),
      fetchQueueItems(sql, { status: "approved", limit: 200 }),
      fetchUnsubscribedSet(sql),
      fetchCustomerRecordsReadOnly(sql),
      fetchLastSentByCustomer(sql),
      fetchSentTemplateCustomerKeys(sql),
    ])

  const dueItems = approvedItems.filter((item) => !item.scheduledFor || item.scheduledFor <= todayIst)
  const { toSend, remainingQuota, deferredCount } = planRateLimitedBatch(dueItems, {
    sentToday,
    dailySendLimit: settings.dailySendLimit,
    batchCap: options.batchCap ?? 20,
  })

  if (toSend.length === 0) {
    return {
      sent: 0,
      failed: 0,
      skipped: 0,
      deferred: deferredCount,
      remainingQuota,
      message:
        remainingQuota <= 0
          ? `Daily limit reached (${sentToday}/${settings.dailySendLimit} sent today IST).`
          : "No approved emails due to send.",
    }
  }

  const customerById = new Map(customers.map((c) => [c.id, c]))
  let sent = 0
  let failed = 0
  let skipped = 0

  for (let i = 0; i < toSend.length; i++) {
    const item = toSend[i]
    const customer = customerById.get(item.customerId)

    // Re-evaluate hard suppression at send time
    const suppression = evaluateSuppression({
      email: item.recipientEmail,
      verificationStatus: customer?.verificationStatus ?? "unverified",
      autoFollowupDisabled: customer?.autoFollowupDisabled ?? false,
      contactSuspendedUntil: customer?.contactSuspendedUntil ?? null,
      todayIst,
      unsubscribedEmails: unsubscribed,
    })

    if (suppression.suppressed) {
      const reason = suppression.reasons.join("; ")
      await sql`
        UPDATE email_queue
        SET status = 'skipped', suppression_reason = ${reason}, updated_at = now()
        WHERE id = ${item.id}
      `
      await insertEmailLog(sql, {
        queueId: item.id,
        campaignId: item.campaignId,
        customerId: item.customerId,
        recipientEmail: item.recipientEmail,
        subject: item.subject,
        templateSlug: item.templateSlug ?? "",
        provider: sender.name,
        status: "skipped",
        reason,
      })
      skipped++
      continue
    }

    // Re-check template deduplication & cooldown
    const dedupe = checkDeduplicationAndCooldown({
      customerId: item.customerId,
      templateSlug: item.templateSlug,
      cooldownDays: settings.cooldownDays,
      todayIst,
      sentTemplateCustomerKeys: sentTemplateKeys,
      lastSentAtIso: lastSentMap.get(item.customerId) ?? null,
    })

    if (!dedupe.allowed) {
      await sql`
        UPDATE email_queue
        SET status = 'skipped', suppression_reason = ${dedupe.reason}, updated_at = now()
        WHERE id = ${item.id}
      `
      await insertEmailLog(sql, {
        queueId: item.id,
        campaignId: item.campaignId,
        customerId: item.customerId,
        recipientEmail: item.recipientEmail,
        subject: item.subject,
        templateSlug: item.templateSlug ?? "",
        provider: sender.name,
        status: "skipped",
        reason: dedupe.reason,
      })
      skipped++
      continue
    }

    // Claim row optimistically
    const claimed = (await sql`
      UPDATE email_queue
      SET status = 'sending', attempts = attempts + 1, updated_at = now()
      WHERE id = ${item.id} AND status = 'approved'
      RETURNING id
    `) as Record<string, unknown>[]
    if (claimed.length === 0) continue

    try {
      const rendered = renderOutboundEmail({
        bodyHtml: item.bodyHtml,
        bodyText: item.bodyText,
        recipientEmail: item.recipientEmail,
        customerId: item.customerId,
        isMarketing: item.isMarketing,
        settings,
        publicBaseUrlFallback: cfg.publicBaseUrl,
        unsubscribeSecret: cfg.unsubscribeSecret,
      })

      const result = await sender.send({
        to: item.recipientEmail,
        fromName: settings.senderName || cfg.zohoFromName,
        replyTo: settings.replyToEmail || cfg.zohoEmail,
        subject: item.subject,
        html: rendered.html,
        text: rendered.text,
        headers: rendered.headers,
      })

      await sql`
        UPDATE email_queue
        SET status = 'sent', sent_at = now(), last_error = NULL, updated_at = now()
        WHERE id = ${item.id}
      `
      await insertEmailLog(sql, {
        queueId: item.id,
        campaignId: item.campaignId,
        customerId: item.customerId,
        recipientEmail: item.recipientEmail,
        subject: item.subject,
        templateSlug: item.templateSlug ?? "",
        provider: result.provider,
        providerMessageId: result.messageId,
        status: "sent",
      })
      lastSentMap.set(item.customerId, new Date().toISOString())
      if (item.templateSlug) sentTemplateKeys.add(`${item.templateSlug}:${item.customerId}`)
      sent++
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to send email"
      await sql`
        UPDATE email_queue
        SET status = 'failed', last_error = ${message.slice(0, 500)}, updated_at = now()
        WHERE id = ${item.id}
      `
      await insertEmailLog(sql, {
        queueId: item.id,
        campaignId: item.campaignId,
        customerId: item.customerId,
        recipientEmail: item.recipientEmail,
        subject: item.subject,
        templateSlug: item.templateSlug ?? "",
        provider: sender.name,
        status: "failed",
        errorMessage: message,
      })
      failed++
    }

    // Small delay between sends to protect the Zoho Mail mailbox from rate freezes
    if (i < toSend.length - 1 && settings.sendDelayMs > 0) {
      await sleep(Math.min(settings.sendDelayMs, 5000))
    }
  }

  return {
    sent,
    failed,
    skipped,
    deferred: deferredCount,
    remainingQuota: Math.max(0, remainingQuota - sent),
    message: `Processed batch: ${sent} sent, ${skipped} skipped, ${failed} failed, ${deferredCount} remaining.`,
  }
}
