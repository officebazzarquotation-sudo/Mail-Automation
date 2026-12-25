import { addDays, daysBetween, financialYear } from "./dates"
import { evaluateSuppression } from "./email-safety"
import type { CustomerRecord, InternalSegmentKey, SegmentedCustomer } from "./types"

/** Fixed grace period after Expected Purchase Date (matches OB Analytical Software). */
export const PURCHASE_GRACE_PERIOD_DAYS = 7

/** Minimum calendar days since last purchase for 1–2 invoice Repeat Purchase Development. */
export const REPEAT_MIN_DAYS = 30

export interface PurchaseCycleResult {
  distinctPurchaseDates: number
  lastPurchaseDate: string | null
  daysSinceLastPurchase: number | null
  medianCycleDays: number | null
  expectedPurchaseDate: string | null
  graceEndDate: string | null
  daysPastExpected: number
  overdueDays: number
  inGracePeriod: boolean
  lastPurchaseFy: number | null
}

/**
 * Evaluates expected purchase date & fixed 7-day grace window matching
 * OB Analytical Software (`src/domain/products/activity.ts`).
 */
export function evaluatePurchaseDue(lastPurchaseDate: string, cycleDays: number, asOf: string) {
  const expectedPurchaseDate = addDays(lastPurchaseDate, cycleDays)
  const graceEndDate = addDays(expectedPurchaseDate, PURCHASE_GRACE_PERIOD_DAYS)
  const rawDaysPast = daysBetween(expectedPurchaseDate, asOf)
  const daysPastExpected = Math.max(0, rawDaysPast)
  const inGracePeriod = asOf > expectedPurchaseDate && asOf <= graceEndDate
  const overdueDays = Math.max(0, daysBetween(graceEndDate, asOf))

  return {
    expectedPurchaseDate,
    graceEndDate,
    daysPastExpected,
    overdueDays,
    inGracePeriod,
  }
}

export function computeMedianCycleDays(sortedUniqueDates: string[]): number | null {
  if (sortedUniqueDates.length < 3) return null
  const intervals: number[] = []
  for (let i = 1; i < sortedUniqueDates.length; i++) {
    intervals.push(daysBetween(sortedUniqueDates[i - 1], sortedUniqueDates[i]))
  }
  intervals.sort((a, b) => a - b)
  const mid = Math.floor(intervals.length / 2)
  const raw =
    intervals.length % 2 === 1
      ? intervals[mid]
      : Math.round((intervals[mid - 1] + intervals[mid]) / 2)
  return Math.max(1, raw)
}

export function classifyCustomerSegment(
  billDates: string[],
  todayIst: string,
  coverageThrough?: string | null,
): PurchaseCycleResult & { segment: InternalSegmentKey } {
  const effectiveAsOf =
    coverageThrough && coverageThrough < todayIst ? coverageThrough : todayIst
  const uniqueDates = [...new Set(billDates.map((d) => d.slice(0, 10)))]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayIst)
    .sort()

  const distinctPurchaseDates = uniqueDates.length
  const lastPurchaseDate = uniqueDates.at(-1) ?? null
  const lastPurchaseFy = lastPurchaseDate ? financialYear(lastPurchaseDate) : null
  const currentFy = financialYear(effectiveAsOf)
  const daysSinceLastPurchase = lastPurchaseDate
    ? Math.max(0, daysBetween(lastPurchaseDate, effectiveAsOf))
    : null

  // 5. New Business Development: 0 recorded invoices
  if (distinctPurchaseDates === 0 || !lastPurchaseDate) {
    return {
      segment: "new_business",
      distinctPurchaseDates: 0,
      lastPurchaseDate: null,
      daysSinceLastPurchase: null,
      medianCycleDays: null,
      expectedPurchaseDate: null,
      graceEndDate: null,
      daysPastExpected: 0,
      overdueDays: 0,
      inGracePeriod: false,
      lastPurchaseFy: null,
    }
  }

  // 4. Repeat Purchase Development: 1 or 2 distinct purchase dates (do NOT invent predicted cycles)
  if (distinctPurchaseDates < 3) {
    const isThirtyPlus = (daysSinceLastPurchase ?? 0) >= REPEAT_MIN_DAYS
    return {
      segment: isThirtyPlus ? "repeat_development" : "repeat_recent",
      distinctPurchaseDates,
      lastPurchaseDate,
      daysSinceLastPurchase,
      medianCycleDays: null,
      expectedPurchaseDate: null,
      graceEndDate: null,
      daysPastExpected: 0,
      overdueDays: 0,
      inGracePeriod: false,
      lastPurchaseFy,
    }
  }

  // 3+ distinct purchase dates: compute median cycle
  const medianCycleDays = computeMedianCycleDays(uniqueDates) ?? 30
  const due = evaluatePurchaseDue(lastPurchaseDate, medianCycleDays, effectiveAsOf)

  // 6. Active Customers: Expected Purchase Date has not arrived yet
  if (effectiveAsOf <= due.expectedPurchaseDate) {
    return {
      segment: "active",
      distinctPurchaseDates,
      lastPurchaseDate,
      daysSinceLastPurchase,
      medianCycleDays,
      ...due,
      lastPurchaseFy,
    }
  }

  // 1. Grace Period: past Expected Purchase Date, within fixed 7 calendar days (days 1..7)
  if (due.inGracePeriod) {
    return {
      segment: "grace_period",
      distinctPurchaseDates,
      lastPurchaseDate,
      daysSinceLastPurchase,
      medianCycleDays,
      ...due,
      lastPurchaseFy,
    }
  }

  // Day 8+ after Expected Purchase Date: split by Current FY vs previous FY
  const segment: InternalSegmentKey =
    lastPurchaseFy === currentFy ? "current_fy_overdue" : "reactivation"

  return {
    segment,
    distinctPurchaseDates,
    lastPurchaseDate,
    daysSinceLastPurchase,
    medianCycleDays,
    ...due,
    lastPurchaseFy,
  }
}

export function buildSegmentedCustomers(
  records: CustomerRecord[],
  options: {
    todayIst: string
    coverageThrough?: string | null
    unsubscribedEmails: Set<string>
    lastSentByCustomer?: Map<string, string>
  },
): SegmentedCustomer[] {
  return records.map((rec) => {
    const classified = classifyCustomerSegment(
      rec.billDates,
      options.todayIst,
      options.coverageThrough,
    )
    const suppression = evaluateSuppression({
      email: rec.effectiveEmail,
      verificationStatus: rec.verificationStatus,
      autoFollowupDisabled: rec.autoFollowupDisabled,
      contactSuspendedUntil: rec.contactSuspendedUntil,
      todayIst: options.todayIst,
      unsubscribedEmails: options.unsubscribedEmails,
    })

    return {
      id: rec.id,
      name: rec.name,
      city: rec.city,
      effectiveEmail: rec.effectiveEmail,
      emailSource: rec.emailSource,
      overrideVerified: rec.overrideVerified,
      verificationStatus: rec.verificationStatus,
      contactSuspendedUntil: rec.contactSuspendedUntil,
      autoFollowupDisabled: rec.autoFollowupDisabled,
      segment: classified.segment,
      distinctPurchaseDates: classified.distinctPurchaseDates,
      lastPurchaseDate: classified.lastPurchaseDate,
      daysSinceLastPurchase: classified.daysSinceLastPurchase,
      medianCycleDays: classified.medianCycleDays,
      expectedPurchaseDate: classified.expectedPurchaseDate,
      graceEndDate: classified.graceEndDate,
      daysPastExpected: classified.daysPastExpected,
      overdueDays: classified.overdueDays,
      lastPurchaseFy: classified.lastPurchaseFy,
      isUnsubscribed: suppression.isUnsubscribed,
      suppressed: suppression.suppressed,
      suppressionReasons: suppression.reasons,
      lastEmailSentAt: options.lastSentByCustomer?.get(rec.id) ?? null,
      recentProductNames: rec.recentProductNames,
    }
  })
}
