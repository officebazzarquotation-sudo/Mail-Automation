import { describe, expect, it } from "vitest"
import { financialYear, fyLabel } from "../src/domain/dates"
import {
  classifyCustomerSegment,
  evaluatePurchaseDue,
  PURCHASE_GRACE_PERIOD_DAYS,
} from "../src/domain/segments"

describe("7-day grace period & customer segments (Asia/Kolkata)", () => {
  it("keeps grace period fixed at 7 calendar days", () => {
    expect(PURCHASE_GRACE_PERIOD_DAYS).toBe(7)
  })

  it("classifies day 0 (expected date) as Active, days 1-7 as Grace Period, day 8+ as Overdue", () => {
    // 3 purchases spaced 30 days apart -> median cycle = 30d, last = 2026-10-01, expected = 2026-10-31
    const bills = ["2026-08-02", "2026-09-01", "2026-10-01"]

    const day0 = classifyCustomerSegment(bills, "2026-10-31")
    expect(day0.segment).toBe("active")
    expect(day0.expectedPurchaseDate).toBe("2026-10-31")
    expect(day0.graceEndDate).toBe("2026-11-07")
    expect(day0.overdueDays).toBe(0)

    const day1 = classifyCustomerSegment(bills, "2026-11-01")
    expect(day1.segment).toBe("grace_period")
    expect(day1.daysPastExpected).toBe(1)
    expect(day1.overdueDays).toBe(0)

    const day7 = classifyCustomerSegment(bills, "2026-11-07")
    expect(day7.segment).toBe("grace_period")
    expect(day7.daysPastExpected).toBe(7)
    expect(day7.overdueDays).toBe(0)

    const day8 = classifyCustomerSegment(bills, "2026-11-08")
    expect(day8.segment).toBe("current_fy_overdue")
    expect(day8.daysPastExpected).toBe(8)
    expect(day8.overdueDays).toBe(1)
  })

  it("splits day 8+ overdue between Current FY Overdue and Customer Reactivation across April 1 FY boundary", () => {
    expect(financialYear("2026-03-31")).toBe(2025)
    expect(financialYear("2026-04-01")).toBe(2026)
    expect(fyLabel(2026)).toBe("FY 2026–27")

    // Last purchase on 2026-03-15 (FY 2025-26), 30d cycle -> expected 2026-04-14, grace ends 2026-04-21
    const prevFyBills = ["2026-01-14", "2026-02-13", "2026-03-15"]
    const lapsed = classifyCustomerSegment(prevFyBills, "2026-04-22")
    expect(lapsed.segment).toBe("reactivation")
    expect(lapsed.lastPurchaseFy).toBe(2025)
    expect(lapsed.overdueDays).toBe(1)

    // Same last purchase evaluated inside FY 2025-26 would be current_fy_overdue if overdue
    const sameFyBills = ["2026-04-01", "2026-04-16", "2026-05-01"]
    const currentFy = classifyCustomerSegment(sameFyBills, "2026-05-25")
    expect(currentFy.segment).toBe("current_fy_overdue")
    expect(currentFy.lastPurchaseFy).toBe(2026)
  })

  it("never invents predicted cycles for 1-2 purchase dates and gates Repeat Development at 30+ days", () => {
    const twoBills = ["2026-09-01", "2026-10-01"]

    const under30 = classifyCustomerSegment(twoBills, "2026-10-30")
    expect(under30.segment).toBe("repeat_recent")
    expect(under30.medianCycleDays).toBeNull()
    expect(under30.expectedPurchaseDate).toBeNull()

    const at30 = classifyCustomerSegment(twoBills, "2026-10-31")
    expect(at30.segment).toBe("repeat_development")
    expect(at30.medianCycleDays).toBeNull()
    expect(at30.expectedPurchaseDate).toBeNull()
    expect(at30.daysSinceLastPurchase).toBe(30)
  })

  it("classifies 0 invoices as New Business Development", () => {
    const result = classifyCustomerSegment([], "2026-12-25")
    expect(result.segment).toBe("new_business")
    expect(result.distinctPurchaseDates).toBe(0)
    expect(result.lastPurchaseDate).toBeNull()
  })

  it("evaluates due dates cleanly when coverage lags behind today", () => {
    const bills = ["2026-08-01", "2026-09-01", "2026-10-01"]
    // Median cycle = 31d -> expected = 2026-11-01; with coverage = 2026-11-04 -> grace period day 3
    const result = classifyCustomerSegment(bills, "2026-12-25", "2026-11-04")
    expect(result.segment).toBe("grace_period")
    expect(result.daysPastExpected).toBe(3)
    const due = evaluatePurchaseDue("2026-10-01", 31, "2026-11-04")
    expect(due.inGracePeriod).toBe(true)
  })
})
