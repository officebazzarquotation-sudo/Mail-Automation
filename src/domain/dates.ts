export const TIME_ZONE = "Asia/Kolkata"

const DAY_MS = 86_400_000

const istDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: TIME_ZONE,
})

const istDateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
})

const shortMonthFormatter = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  timeZone: "UTC",
})

export function kolkataDate(value: Date): string {
  return istDateFormatter.format(value)
}

export function businessToday(now: Date = new Date()): string {
  return kolkataDate(now)
}

export function toUtcDay(dateStr: string): Date {
  return new Date(`${dateStr.slice(0, 10)}T00:00:00Z`)
}

export function dayString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(dateStr: string, count: number): string {
  return dayString(new Date(toUtcDay(dateStr).valueOf() + count * DAY_MS))
}

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((toUtcDay(toDate).valueOf() - toUtcDay(fromDate).valueOf()) / DAY_MS)
}

/**
 * Indian Financial Year (April 1 – March 31).
 * Returns starting calendar year, e.g. 2026 for FY 2026-27 (2026-04-01..2027-03-31).
 */
export function financialYear(dateStr: string): number {
  const date = toUtcDay(dateStr)
  return date.getUTCFullYear() - (date.getUTCMonth() < 3 ? 1 : 0)
}

export function fyLabel(year: number): string {
  return `FY ${year}–${String(year + 1).slice(-2)}`
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "—"
  const iso = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return value
  const [year, , day] = iso.split("-")
  return `${day} ${shortMonthFormatter.format(toUtcDay(iso))} ${year}`
}

export function formatIstDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—"
  const date = typeof value === "string" ? new Date(value) : value
  if (Number.isNaN(date.valueOf())) return "—"
  return `${istDateTimeFormatter.format(date)} IST`
}

/**
 * Returns the UTC ISO timestamp corresponding to 00:00:00 Asia/Kolkata on `dateStr`.
 * IST is a fixed UTC+05:30 offset (no DST).
 */
export function istStartOfDayIso(dateStr: string): string {
  return new Date(`${dateStr.slice(0, 10)}T00:00:00+05:30`).toISOString()
}
