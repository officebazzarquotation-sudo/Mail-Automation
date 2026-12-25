import { describe, expect, it } from "vitest"
import {
  checkDeduplicationAndCooldown,
  evaluateSuppression,
  isValidEmail,
  planRateLimitedBatch,
  sanitizeEmailHtml,
} from "../src/domain/email-safety"

describe("Hard suppression, deduplication, cooldown, and rate limiting", () => {
  const baseInput = {
    email: "buyer@company.in",
    verificationStatus: "verified" as const,
    autoFollowupDisabled: false,
    contactSuspendedUntil: null,
    todayIst: "2026-12-25",
    unsubscribedEmails: new Set<string>(),
  }

  it("allows a clean verified customer with valid email", () => {
    const res = evaluateSuppression(baseInput)
    expect(res.suppressed).toBe(false)
    expect(res.isUnsubscribed).toBe(false)
    expect(res.reasons).toEqual([])
  })

  it("blocks missing or invalid email addresses", () => {
    expect(evaluateSuppression({ ...baseInput, email: "" }).suppressed).toBe(true)
    expect(evaluateSuppression({ ...baseInput, email: "not-an-email" }).suppressed).toBe(true)
    expect(isValidEmail("a..b@domain.com")).toBe(false)
    expect(isValidEmail("valid.user+tag@company.co.in")).toBe(true)
  })

  it("blocks do_not_contact, business_closed, and invalid_contact statuses", () => {
    for (const status of ["do_not_contact", "business_closed", "invalid_contact"] as const) {
      const res = evaluateSuppression({ ...baseInput, verificationStatus: status })
      expect(res.suppressed).toBe(true)
      expect(res.reasons.some((r) => r.includes(status))).toBe(true)
    }
  })

  it("blocks auto_followup_disabled and active suspensions but allows expired suspensions", () => {
    expect(evaluateSuppression({ ...baseInput, autoFollowupDisabled: true }).suppressed).toBe(true)
    expect(
      evaluateSuppression({ ...baseInput, contactSuspendedUntil: "2026-12-25" }).suppressed,
    ).toBe(true)
    expect(
      evaluateSuppression({ ...baseInput, contactSuspendedUntil: "2026-12-24" }).suppressed,
    ).toBe(false)
  })

  it("blocks unsubscribed email addresses case-insensitively", () => {
    const res = evaluateSuppression({
      ...baseInput,
      email: "BUYER@Company.IN",
      unsubscribedEmails: new Set(["buyer@company.in"]),
    })
    expect(res.suppressed).toBe(true)
    expect(res.isUnsubscribed).toBe(true)
  })

  it("enforces campaign uniqueness, template uniqueness, and 7-day cooldown", () => {
    const dupCampaign = checkDeduplicationAndCooldown({
      customerId: "c1",
      campaignId: "cmp1",
      cooldownDays: 7,
      todayIst: "2026-12-25",
      existingCampaignCustomerKeys: new Set(["cmp1:c1"]),
    })
    expect(dupCampaign.allowed).toBe(false)

    const dupTemplate = checkDeduplicationAndCooldown({
      customerId: "c1",
      templateSlug: "diwali-2026",
      cooldownDays: 7,
      todayIst: "2026-12-25",
      sentTemplateCustomerKeys: new Set(["diwali-2026:c1"]),
    })
    expect(dupTemplate.allowed).toBe(false)

    const withinCooldown = checkDeduplicationAndCooldown({
      customerId: "c1",
      cooldownDays: 7,
      todayIst: "2026-12-25",
      lastSentAtIso: "2026-12-20T04:00:00.000Z", // 5 days ago in IST
    })
    expect(withinCooldown.allowed).toBe(false)

    const afterCooldown = checkDeduplicationAndCooldown({
      customerId: "c1",
      cooldownDays: 7,
      todayIst: "2026-12-25",
      lastSentAtIso: "2026-12-18T04:00:00.000Z", // 7 days ago in IST
    })
    expect(afterCooldown.allowed).toBe(true)
  })

  it("caps outbound sends strictly at the daily Zoho limit (default 30/day)", () => {
    const items = Array.from({ length: 18 }, (_, i) => `q-${i}`)
    const plan = planRateLimitedBatch(items, {
      sentToday: 25,
      dailySendLimit: 30,
    })
    expect(plan.remainingQuota).toBe(5)
    expect(plan.toSend).toHaveLength(5)
    expect(plan.deferredCount).toBe(13)

    const exhausted = planRateLimitedBatch(items, {
      sentToday: 30,
      dailySendLimit: 30,
    })
    expect(exhausted.toSend).toHaveLength(0)
    expect(exhausted.deferredCount).toBe(18)
  })

  it("sanitizes unsafe scripts and event handlers from email HTML", () => {
    const dirty = `<p onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:alert(2)">Click</a>`
    const clean = sanitizeEmailHtml(dirty)
    expect(clean).not.toContain("<script")
    expect(clean).not.toContain("onclick")
    expect(clean).not.toContain("javascript:")
    expect(clean).toContain("<p")
  })
})
