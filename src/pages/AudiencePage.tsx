import { useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Search, Users } from "lucide-react"
import {
  Badge,
  Card,
  EmptyState,
  SegmentBadge,
} from "../components/ui/primitives"
import { formatShortDate } from "../domain/dates"
import { SEGMENT_META, type SegmentedCustomer } from "../domain/types"
import { api } from "../lib/api"

export function AudiencePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [segment, setSegment] = useState(searchParams.get("segment") ?? "all")
  const [emailFilter, setEmailFilter] = useState("all")
  const [verification, setVerification] = useState("all")
  const [suppression, setSuppression] = useState("all")
  const [search, setSearch] = useState("")
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [customers, setCustomers] = useState<SegmentedCustomer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [visibleLimit, setVisibleLimit] = useState(150)

  useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      setLoading(true)
      setError("")
      try {
        const res = await api.audience({
          segment,
          email: emailFilter,
          verification,
          suppression,
          search: search.trim(),
        })
        if (!active) return
        setCounts(res.counts)
        setCustomers(res.customers)
        setVisibleLimit(150)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : "Failed to load audience.")
      } finally {
        if (active) setLoading(false)
      }
    }, 180)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [segment, emailFilter, verification, suppression, search])

  const selectSegment = (key: string) => {
    setSegment(key)
    const next = new URLSearchParams(searchParams)
    if (key === "all") next.delete("segment")
    else next.set("segment", key)
    setSearchParams(next, { replace: true })
  }

  return (
    <div className="grid gap-4">
      {/* Segment tabs */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => selectSegment("all")}
          className={`rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
            segment === "all"
              ? "border-[#4b72e6] bg-[#203b6a] text-white"
              : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          }`}
        >
          All <span className="ml-1 tabular-nums opacity-80">{counts.all ?? 0}</span>
        </button>
        {SEGMENT_META.map((seg) => (
          <button
            key={seg.key}
            type="button"
            onClick={() => selectSegment(seg.key)}
            className={`rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              segment === seg.key
                ? "border-[#4b72e6] bg-[#203b6a] text-white"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            {seg.shortLabel}{" "}
            <span className="ml-1 tabular-nums opacity-80">{counts[seg.key] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Filters toolbar */}
      <Card className="p-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
            <input
              type="search"
              placeholder="Search customer, city, or email…"
              className="ob-input pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="ob-select"
            value={emailFilter}
            onChange={(e) => setEmailFilter(e.target.value)}
            aria-label="Filter by email availability"
          >
            <option value="all">Email: All</option>
            <option value="has_email">Has Email</option>
            <option value="no_email">Missing Email</option>
          </select>
          <select
            className="ob-select"
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            aria-label="Filter by verification status"
          >
            <option value="all">Verification: All</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
            <option value="invalid_contact">Invalid Contact</option>
            <option value="business_closed">Business Closed</option>
            <option value="do_not_contact">Do Not Contact</option>
          </select>
          <select
            className="ob-select"
            value={suppression}
            onChange={(e) => setSuppression(e.target.value)}
            aria-label="Filter by eligibility"
          >
            <option value="all">Eligibility: All</option>
            <option value="eligible">Eligible to Email</option>
            <option value="suppressed">Suppressed</option>
            <option value="unsubscribed">Unsubscribed Only</option>
          </select>
        </div>
      </Card>

      {/* Audience table */}
      <Card>
        {error ? (
          <EmptyState title="Unable to load audience" detail={error} />
        ) : loading ? (
          <div className="py-14 text-center text-[13px] text-[var(--muted-foreground)]">
            Evaluating customer segments…
          </div>
        ) : customers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No matching customers"
            detail="Try clearing one of the segment, email, verification, or suppression filters."
          />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Segment</th>
                  <th>Email Address</th>
                  <th className="text-right">Bills</th>
                  <th>Last / Expected</th>
                  <th>Verification</th>
                  <th>Send Eligibility</th>
                </tr>
              </thead>
              <tbody>
                {customers.slice(0, visibleLimit).map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="font-medium text-[var(--foreground)]">{c.name}</div>
                      <div className="text-[11px] text-[var(--muted-foreground)]">
                        {c.city || "—"}
                      </div>
                    </td>
                    <td>
                      <SegmentBadge segment={c.segment} />
                      {c.segment === "grace_period" && (
                        <div className="mt-0.5 text-[10.5px] text-[var(--amber-text)]">
                          Day {c.daysPastExpected} of 7 grace
                        </div>
                      )}
                      {c.overdueDays > 0 && (
                        <div className="mt-0.5 text-[10.5px] text-[var(--red-text)]">
                          +{c.overdueDays}d past grace
                        </div>
                      )}
                    </td>
                    <td>
                      {c.effectiveEmail ? (
                        <div>
                          <div className="text-[var(--foreground)]">{c.effectiveEmail}</div>
                          <div className="text-[10.5px] text-[var(--muted-foreground)]">
                            {c.emailSource === "email_contacts"
                              ? "Source: email_contacts"
                              : "Source: customers.email"}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[var(--muted-foreground)]">—</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{c.distinctPurchaseDates}</td>
                    <td className="whitespace-nowrap">
                      <div className="tabular-nums text-[var(--foreground)]">
                        {formatShortDate(c.lastPurchaseDate)}
                      </div>
                      <div className="text-[10.5px] text-[var(--muted-foreground)] tabular-nums">
                        {c.expectedPurchaseDate
                          ? `Exp: ${formatShortDate(c.expectedPurchaseDate)} (${c.medianCycleDays}d)`
                          : c.daysSinceLastPurchase !== null
                            ? `${c.daysSinceLastPurchase}d ago`
                            : "No invoices"}
                      </div>
                    </td>
                    <td>
                      <Badge
                        tone={
                          c.verificationStatus === "verified"
                            ? "green"
                            : c.verificationStatus === "unverified"
                              ? "gray"
                              : "red"
                        }
                      >
                        {c.verificationStatus}
                      </Badge>
                    </td>
                    <td>
                      {c.suppressed ? (
                        <div className="flex flex-wrap gap-1">
                          {c.suppressionReasons.map((r) => (
                            <Badge key={r} tone={c.isUnsubscribed ? "red" : "amber"}>
                              {r}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <Badge tone="green">Eligible</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {customers.length > visibleLimit && (
              <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2.5 text-[12px] text-[var(--muted-foreground)]">
                <span>
                  Showing <strong className="text-[var(--foreground)]">{visibleLimit}</strong> of{" "}
                  <strong className="text-[var(--foreground)]">{customers.length}</strong> matching customers
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 150)}
                  className="rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-1 font-medium text-[var(--foreground)] hover:bg-[#27364e]"
                >
                  Load 150 more
                </button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  )
}
