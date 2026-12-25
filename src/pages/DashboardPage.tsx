import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { AlertCircle, ArrowRight, RefreshCw, Sparkles } from "lucide-react"
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  SegmentBadge,
  StatTile,
  StatusBadge,
} from "../components/ui/primitives"
import { formatIstDateTime, formatShortDate } from "../domain/dates"
import { SEGMENT_META, type DashboardSummary } from "../domain/types"
import { api } from "../lib/api"

export function DashboardPage() {
  const [data, setData] = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const load = async () => {
    setLoading(true)
    setError("")
    try {
      setData(await api.dashboard())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  if (loading && !data) {
    return <div className="py-16 text-center text-[13px] text-[var(--muted-foreground)]">Loading dashboard metrics…</div>
  }

  if (error && !data) {
    return (
      <Card className="p-6">
        <EmptyState
          icon={<AlertCircle className="h-5 w-5" />}
          title="Could not load dashboard"
          detail={error}
          action={
            <Button onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          }
        />
      </Card>
    )
  }

  if (!data) return null

  const quotaPct = Math.min(
    100,
    Math.round((data.sentTodayCount / Math.max(1, data.dailySendLimit)) * 100),
  )

  return (
    <div className="grid gap-5">
      {/* Top context strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[12.5px] text-[var(--muted-foreground)]">
            {data.currentFyLabel} · Invoice coverage through{" "}
            <strong className="text-[var(--foreground)]">
              {formatShortDate(data.coverageThrough)}
            </strong>{" "}
            (Asia/Kolkata)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Link to="/compose">
            <Button size="sm" variant="primary">
              <Sparkles className="h-3.5 w-3.5" /> New AI Campaign
            </Button>
          </Link>
        </div>
      </div>

      {/* Primary KPI row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile
          label="Contacts With Email"
          value={data.customersWithEmail}
          meta={`of ${data.totalCustomers} total customers`}
          tone="blue"
        />
        <StatTile
          label="Suppressed / Opted Out"
          value={data.suppressedCount}
          meta={`${data.unsubscribedCount} unsubscribed`}
          tone="amber"
        />
        <StatTile
          label="Pending Approval"
          value={data.pendingApprovalCount}
          meta={`${data.approvedQueueCount} approved & queued`}
        />
        <StatTile
          label="Sent Today (IST)"
          value={`${data.sentTodayCount} / ${data.dailySendLimit}`}
          meta={`${quotaPct}% of daily Zoho limit`}
          tone={quotaPct >= 90 ? "amber" : "green"}
        />
        <StatTile
          label="Failed Emails"
          value={data.failedCount}
          meta="Review in Approval Queue"
          tone={data.failedCount > 0 ? "red" : "default"}
        />
      </div>

      {/* Daily quota meter */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-medium text-[var(--foreground)]">
            Daily Send Quota Protection ({data.providerStatus.activeProvider === "zeptomail" ? "Zoho ZeptoMail" : "Zoho Mail SMTP"})
          </span>
          <span className="tabular-nums text-[var(--muted-foreground)]">
            {data.sentTodayCount} sent · {Math.max(0, data.dailySendLimit - data.sentTodayCount)} remaining today
          </span>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--muted)]">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${quotaPct}%`,
              background: quotaPct >= 95 ? "#e05a6d" : quotaPct >= 75 ? "#e3a73b" : "#3a66e3",
            }}
          />
        </div>
      </Card>

      {/* Main split grid: Segment table + Recent Campaigns */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader
            title="Customer Segments"
            subtitle="Calculated dynamically from read-only invoices"
            action={
              <Link
                to="/audience"
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--primary)] hover:underline"
              >
                Browse all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Segment</th>
                  <th className="text-right">Customers</th>
                </tr>
              </thead>
              <tbody>
                {SEGMENT_META.map((seg) => (
                  <tr key={seg.key}>
                    <td>
                      <Link to={`/audience?segment=${seg.key}`} className="group block">
                        <div className="flex items-center gap-2">
                          <SegmentBadge segment={seg.key} />
                          <span className="font-medium text-[var(--foreground)] group-hover:text-[var(--primary)]">
                            {seg.label}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                          {seg.description}
                        </div>
                      </Link>
                    </td>
                    <td className="text-right font-semibold tabular-nums text-[var(--foreground)]">
                      {data.segmentCounts[seg.key] ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader
            title="Recent Campaigns"
            subtitle="Preview & approve mode protects every send batch"
            action={
              <Link
                to="/queue"
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--primary)] hover:underline"
              >
                Open queue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {data.recentCampaigns.length === 0 ? (
            <EmptyState
              title="No campaigns yet"
              detail="Draft your first personalized B2B email with Gemini and queue it for preview & approval."
              action={
                <Link to="/compose">
                  <Button variant="primary" size="sm">
                    <Sparkles className="h-3.5 w-3.5" /> Open AI Compose
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Segment</th>
                    <th className="text-right">Pending</th>
                    <th className="text-right">Sent</th>
                    <th className="text-right">Skipped</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentCampaigns.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div className="font-medium text-[var(--foreground)]">{c.name}</div>
                        <div className="text-[11px] text-[var(--muted-foreground)]">
                          {c.templateName || "Custom"} · {formatIstDateTime(c.createdAt)}
                        </div>
                      </td>
                      <td>
                        {c.segmentFilter === "all" ? (
                          <Badge tone="gray">All</Badge>
                        ) : (
                          <SegmentBadge segment={c.segmentFilter} />
                        )}
                      </td>
                      <td className="text-right tabular-nums">{c.counts?.pendingApproval ?? 0}</td>
                      <td className="text-right tabular-nums text-[var(--green-text)]">
                        {c.counts?.sent ?? 0}
                      </td>
                      <td className="text-right tabular-nums text-[var(--muted-foreground)]">
                        {c.counts?.skipped ?? 0}
                      </td>
                      <td>
                        <StatusBadge status={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
