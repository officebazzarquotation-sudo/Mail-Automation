import { useEffect, useState } from "react"
import { History, Plus, RefreshCw, ShieldBan } from "lucide-react"
import { Badge, Button, Card, EmptyState, StatusBadge } from "../components/ui/primitives"
import { formatIstDateTime } from "../domain/dates"
import type { EmailLogItem, UnsubscribeEntry } from "../domain/types"
import { api } from "../lib/api"

export function LogsPage() {
  const [tab, setTab] = useState<"logs" | "unsubscribes">("logs")
  const [statusFilter, setStatusFilter] = useState("all")
  const [logs, setLogs] = useState<EmailLogItem[]>([])
  const [unsubs, setUnsubs] = useState<UnsubscribeEntry[]>([])
  const [manualEmail, setManualEmail] = useState("")
  const [manualReason, setManualReason] = useState("")
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState("")

  const load = async () => {
    setLoading(true)
    try {
      const [logRes, unsubRes] = await Promise.all([
        api.logs(statusFilter),
        api.unsubscribes(),
      ])
      setLogs(logRes.logs)
      setUnsubs(unsubRes.entries)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load history.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [statusFilter])

  const handleManualUnsub = async () => {
    if (!manualEmail.trim()) return
    try {
      await api.addUnsubscribe(manualEmail.trim(), manualReason.trim() || "Added manually")
      setManualEmail("")
      setManualReason("")
      setNotice("Email added to hard unsubscribe suppression list.")
      await load()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not add unsubscribe.")
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab("logs")}
            className={`rounded-md border px-3 py-1.5 text-[12px] font-medium ${
              tab === "logs"
                ? "border-[#4b72e6] bg-[#203b6a] text-white"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]"
            }`}
          >
            Sent &amp; Audit Logs ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("unsubscribes")}
            className={`rounded-md border px-3 py-1.5 text-[12px] font-medium ${
              tab === "unsubscribes"
                ? "border-[#4b72e6] bg-[#203b6a] text-white"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]"
            }`}
          >
            Unsubscribe List ({unsubs.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tab === "logs" && (
            <select
              className="ob-select w-auto py-1.5 text-[12px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="sent">Sent</option>
              <option value="test_sent">Test Sent</option>
              <option value="failed">Failed</option>
              <option value="skipped">Skipped</option>
              <option value="unsubscribed">Unsubscribed</option>
            </select>
          )}
          <Button size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {notice && (
        <div className="rounded-[7px] border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-[12px] text-[var(--foreground)]">
          {notice}
        </div>
      )}

      {tab === "logs" ? (
        <Card>
          {loading ? (
            <div className="py-14 text-center text-[13px] text-[var(--muted-foreground)]">
              Loading email logs…
            </div>
          ) : logs.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No email logs yet"
              detail="Every sent, skipped, failed, test send, and unsubscribe event will appear here with IST timestamps."
            />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Recipient</th>
                    <th>Subject</th>
                    <th>Template</th>
                    <th>Provider</th>
                    <th>Status</th>
                    <th>Reason / Error</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap tabular-nums text-[11.5px] text-[var(--muted-foreground)]">
                        {formatIstDateTime(log.createdAt)}
                      </td>
                      <td className="text-[var(--foreground)]">{log.recipientEmail}</td>
                      <td className="max-w-[260px] truncate text-[var(--foreground)]">
                        {log.subject || "—"}
                      </td>
                      <td className="text-[11.5px] text-[var(--muted-foreground)]">
                        {log.templateSlug || "—"}
                      </td>
                      <td>
                        <Badge tone="gray">{log.provider}</Badge>
                      </td>
                      <td>
                        <StatusBadge status={log.status} />
                      </td>
                      <td className="max-w-[260px] text-[11.5px] text-[var(--muted-foreground)]">
                        {log.errorMessage ? (
                          <span className="text-[var(--red-text)]">{log.errorMessage}</span>
                        ) : (
                          log.reason || "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="grid gap-4">
          <Card className="p-4">
            <div className="mb-2 text-[12.5px] font-semibold text-[var(--foreground)]">
              Add Manual Opt-Out to Suppression List
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="email"
                placeholder="customer@company.in"
                className="ob-input min-w-[220px] flex-1"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
              />
              <input
                type="text"
                placeholder="Reason (optional)"
                className="ob-input min-w-[200px] flex-1"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
              />
              <Button variant="danger" onClick={() => void handleManualUnsub()}>
                <Plus className="h-3.5 w-3.5" /> Suppress Email
              </Button>
            </div>
          </Card>

          <Card>
            {unsubs.length === 0 ? (
              <EmptyState
                icon={<ShieldBan className="h-5 w-5" />}
                title="No unsubscribed emails"
                detail="Anyone who clicks a signed one-click unsubscribe link or is manually suppressed will appear here."
              />
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Source</th>
                      <th>Reason</th>
                      <th>Recorded (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unsubs.map((entry) => (
                      <tr key={entry.id}>
                        <td className="font-medium text-[var(--foreground)]">
                          {entry.normalizedEmail}
                        </td>
                        <td>
                          <Badge tone={entry.source === "one_click_link" ? "amber" : "gray"}>
                            {entry.source === "one_click_link" ? "One-click link" : "Manual"}
                          </Badge>
                        </td>
                        <td className="text-[var(--muted-foreground)]">{entry.reason || "—"}</td>
                        <td className="whitespace-nowrap tabular-nums text-[11.5px] text-[var(--muted-foreground)]">
                          {formatIstDateTime(entry.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
