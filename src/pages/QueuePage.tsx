import { useEffect, useState } from "react"
import { Check, CheckCheck, Eye, Play, RefreshCw, RotateCcw, X } from "lucide-react"
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  SegmentBadge,
  StatusBadge,
} from "../components/ui/primitives"
import { formatIstDateTime } from "../domain/dates"
import type { EmailQueueItem } from "../domain/types"
import { api } from "../lib/api"

const STATUS_TABS = [
  { key: "pending_approval", label: "Pending Approval" },
  { key: "approved", label: "Approved" },
  { key: "failed", label: "Failed" },
  { key: "sent", label: "Sent" },
  { key: "skipped", label: "Skipped" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
]

export function QueuePage() {
  const [statusFilter, setStatusFilter] = useState("pending_approval")
  const [items, setItems] = useState<EmailQueueItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: "green" | "red"; text: string } | null>(null)
  const [editing, setEditing] = useState<EmailQueueItem | null>(null)
  const [editSubject, setEditSubject] = useState("")
  const [editHtml, setEditHtml] = useState("")

  const load = async (status = statusFilter) => {
    setLoading(true)
    try {
      const res = await api.queue({ status })
      setItems(res.items)
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Failed to load queue.",
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(statusFilter)
  }, [statusFilter])

  const act = async (id: string, action: "approve" | "reject" | "retry") => {
    setNotice(null)
    try {
      await api.updateQueueItem(id, { action })
      await load()
    } catch (err) {
      setNotice({ tone: "red", text: err instanceof Error ? err.message : "Action failed." })
    }
  }

  const approveAll = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.approveAll()
      setNotice({ tone: "green", text: `Approved ${res.approvedCount} pending email(s).` })
      await load()
    } catch (err) {
      setNotice({ tone: "red", text: err instanceof Error ? err.message : "Approve all failed." })
    } finally {
      setBusy(false)
    }
  }

  const processBatch = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await api.processQueue()
      setNotice({ tone: res.failed > 0 ? "red" : "green", text: res.message })
      await load()
    } catch (err) {
      setNotice({ tone: "red", text: err instanceof Error ? err.message : "Batch send failed." })
    } finally {
      setBusy(false)
    }
  }

  const openEditor = (item: EmailQueueItem) => {
    setEditing(item)
    setEditSubject(item.subject)
    setEditHtml(item.bodyHtml)
  }

  const saveEdit = async () => {
    if (!editing) return
    setBusy(true)
    try {
      await api.updateQueueItem(editing.id, {
        action: "edit",
        subject: editSubject,
        bodyHtml: editHtml,
        bodyText: editHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      })
      setEditing(null)
      await load()
    } catch (err) {
      setNotice({ tone: "red", text: err instanceof Error ? err.message : "Save failed." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(t.key)}
              className={`rounded-md border px-2.5 py-1.5 text-[12px] font-medium ${
                statusFilter === t.key
                  ? "border-[#4b72e6] bg-[#203b6a] text-white"
                  : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          {statusFilter === "pending_approval" && items.length > 0 && (
            <Button size="sm" onClick={() => void approveAll()} disabled={busy}>
              <CheckCheck className="h-3.5 w-3.5" /> Approve All
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => void processBatch()} disabled={busy}>
            <Play className="h-3.5 w-3.5" /> Send Approved Batch
          </Button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-[8px] border px-3.5 py-2.5 text-[12.5px] ${
            notice.tone === "green"
              ? "border-[#2f5e53] bg-[var(--green-bg)] text-[var(--green-text)]"
              : "border-[#6e3545] bg-[var(--red-bg)] text-[var(--red-text)]"
          }`}
        >
          {notice.text}
        </div>
      )}

      <Card>
        {loading ? (
          <div className="py-14 text-center text-[13px] text-[var(--muted-foreground)]">
            Loading queue…
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title={`No ${statusFilter.replace("_", " ")} emails`}
            detail="New personalized drafts appear here after you queue a campaign in AI Compose."
          />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Subject &amp; Campaign</th>
                  <th>Segment</th>
                  <th>Status</th>
                  <th>Created / Sent (IST)</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="font-medium text-[var(--foreground)]">
                        {item.recipientName || "—"}
                      </div>
                      <div className="text-[11px] text-[var(--muted-foreground)]">
                        {item.recipientEmail || "(missing)"}
                      </div>
                    </td>
                    <td>
                      <div className="max-w-[340px] truncate font-medium text-[var(--foreground)]">
                        {item.subject}
                      </div>
                      <div className="text-[11px] text-[var(--muted-foreground)]">
                        {item.campaignName || "Campaign"}
                        {item.isMarketing && <span className="ml-1.5 text-[var(--blue-text)]">· Unsub link</span>}
                      </div>
                      {(item.suppressionReason || item.lastError) && (
                        <div className="mt-1">
                          <Badge tone={item.lastError ? "red" : "amber"}>
                            {item.lastError || item.suppressionReason}
                          </Badge>
                        </div>
                      )}
                    </td>
                    <td>
                      <SegmentBadge segment={item.segment} />
                    </td>
                    <td>
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="whitespace-nowrap text-[11.5px] text-[var(--muted-foreground)] tabular-nums">
                      {item.sentAt ? formatIstDateTime(item.sentAt) : formatIstDateTime(item.createdAt)}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => openEditor(item)} title="Preview / Edit">
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {item.status === "pending_approval" && (
                          <>
                            <Button size="sm" onClick={() => void act(item.id, "approve")} title="Approve">
                              <Check className="h-3.5 w-3.5 text-[var(--green-text)]" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void act(item.id, "reject")} title="Reject">
                              <X className="h-3.5 w-3.5 text-[var(--red-text)]" />
                            </Button>
                          </>
                        )}
                        {item.status === "failed" && (
                          <Button size="sm" onClick={() => void act(item.id, "retry")} title="Re-queue for retry">
                            <RotateCcw className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Review Email — ${editing.recipientName}` : ""}
        subtitle={editing?.recipientEmail}
        wide
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Close</Button>
            {editing && ["pending_approval", "approved", "failed"].includes(editing.status) && (
              <Button variant="primary" onClick={() => void saveEdit()} disabled={busy}>
                Save Changes
              </Button>
            )}
          </>
        }
      >
        {editing && (
          <div className="grid gap-4">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
                Subject
              </label>
              <input
                className="ob-input"
                value={editSubject}
                onChange={(e) => setEditSubject(e.target.value)}
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
                  HTML Body
                </label>
                <textarea
                  rows={12}
                  className="ob-textarea font-mono text-[11.5px]"
                  value={editHtml}
                  onChange={(e) => setEditHtml(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
                  Rendered Preview
                </label>
                <iframe
                  title="Queue item preview"
                  sandbox=""
                  srcDoc={`<!doctype html><html><body style="font-family:Inter,sans-serif;padding:16px;font-size:13px;color:#1e293b;background:#fff;">${editHtml}</body></html>`}
                  className="h-[268px] w-full rounded-[7px] border border-[var(--border)] bg-white"
                />
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
