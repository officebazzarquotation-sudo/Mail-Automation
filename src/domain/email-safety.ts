import { daysBetween, kolkataDate } from "./dates"
import type { VerificationStatus } from "./types"

export const BLOCKED_VERIFICATION_STATUSES: ReadonlySet<VerificationStatus> = new Set([
  "do_not_contact",
  "business_closed",
  "invalid_contact",
])

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase()
}

export function isValidEmail(raw: string | null | undefined): boolean {
  const email = normalizeEmail(raw)
  if (!email || email.length > 254) return false
  if (email.includes("..")) return false
  const parts = email.split("@")
  if (parts.length !== 2) return false
  if (parts[0].length > 64 || parts[0].length === 0) return false
  return EMAIL_RE.test(email)
}

export function normalizeCustomerName(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export interface SuppressionInput {
  email: string | null | undefined
  verificationStatus: VerificationStatus
  autoFollowupDisabled: boolean
  contactSuspendedUntil: string | null
  todayIst: string
  unsubscribedEmails: ReadonlySet<string>
}

export interface SuppressionResult {
  suppressed: boolean
  isUnsubscribed: boolean
  reasons: string[]
}

/**
 * Mandatory Hard Suppression List evaluator.
 * Any single reason permanently/temporarily blocks automated or campaign email sends.
 */
export function evaluateSuppression(input: SuppressionInput): SuppressionResult {
  const reasons: string[] = []
  const normalized = normalizeEmail(input.email)
  let isUnsubscribed = false

  if (!normalized) {
    reasons.push("Missing email address")
  } else if (!isValidEmail(normalized)) {
    reasons.push("Invalid email address")
  }

  if (BLOCKED_VERIFICATION_STATUSES.has(input.verificationStatus)) {
    reasons.push(`Status: ${input.verificationStatus}`)
  }

  if (input.autoFollowupDisabled) {
    reasons.push("Auto follow-up disabled")
  }

  if (input.contactSuspendedUntil) {
    const until = input.contactSuspendedUntil.slice(0, 10)
    if (until >= input.todayIst) {
      reasons.push(`Suspended until ${until}`)
    }
  }

  if (normalized && input.unsubscribedEmails.has(normalized)) {
    isUnsubscribed = true
    reasons.push("Unsubscribed")
  }

  return {
    suppressed: reasons.length > 0,
    isUnsubscribed,
    reasons,
  }
}

export interface DedupeCheckInput {
  customerId: string
  templateSlug?: string
  campaignId?: string
  cooldownDays: number
  todayIst: string
  existingCampaignCustomerKeys?: ReadonlySet<string>
  sentTemplateCustomerKeys?: ReadonlySet<string>
  lastSentAtIso?: string | null
}

export interface DedupeCheckResult {
  allowed: boolean
  reason: string | null
}

/**
 * Checks campaign/template uniqueness and configurable minimum cooldown gap (default 7 days).
 */
export function checkDeduplicationAndCooldown(input: DedupeCheckInput): DedupeCheckResult {
  if (input.campaignId && input.existingCampaignCustomerKeys?.has(`${input.campaignId}:${input.customerId}`)) {
    return { allowed: false, reason: "Already queued/sent in this campaign" }
  }

  if (input.templateSlug && input.sentTemplateCustomerKeys?.has(`${input.templateSlug}:${input.customerId}`)) {
    return { allowed: false, reason: `Template "${input.templateSlug}" was already sent to this customer` }
  }

  if (input.cooldownDays > 0 && input.lastSentAtIso) {
    const lastDateIst = kolkataDate(new Date(input.lastSentAtIso))
    const gap = daysBetween(lastDateIst, input.todayIst)
    if (gap < input.cooldownDays) {
      return {
        allowed: false,
        reason: `Cooldown active: last emailed ${gap}d ago (minimum gap ${input.cooldownDays}d)`,
      }
    }
  }

  return { allowed: true, reason: null }
}

/**
 * Computes how many queued items may be sent in the current run without exceeding
 * the configured Zoho Mail daily send limit (default 30/day).
 */
export function planRateLimitedBatch<T>(
  candidates: T[],
  options: {
    sentToday: number
    dailySendLimit: number
    batchCap?: number
  },
): { toSend: T[]; remainingQuota: number; deferredCount: number } {
  const remainingQuota = Math.max(0, options.dailySendLimit - options.sentToday)
  const cap = options.batchCap !== undefined ? Math.min(remainingQuota, options.batchCap) : remainingQuota
  const toSend = candidates.slice(0, Math.max(0, cap))
  return {
    toSend,
    remainingQuota,
    deferredCount: Math.max(0, candidates.length - toSend.length),
  }
}

/** Masks an email address safely for UI status display (never logs passwords). */
export function maskEmail(raw: string | null | undefined): string | null {
  const email = normalizeEmail(raw)
  if (!email.includes("@")) return null
  const [local, domain] = email.split("@")
  if (local.length <= 2) return `${local[0] ?? "*"}***@${domain}`
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`
}

/**
 * Strips potentially dangerous HTML tags/attributes while preserving clean B2B formatting.
 */
export function sanitizeEmailHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<(iframe|object|embed|form|input|button|link|meta)\b[^>]*>/gi, "")
    .replace(/<\/(iframe|object|embed|form|button)>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .trim()
}
