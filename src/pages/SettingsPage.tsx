import { useEffect, useState, type ChangeEvent } from "react"
import * as XLSX from "xlsx"
import { CheckCircle2, FileSpreadsheet, Save, ShieldCheck, Upload } from "lucide-react"
import { Badge, Button, Card, CardHeader } from "../components/ui/primitives"
import type {
  EmailSettings,
  ExcelImportPreviewRow,
  ExcelImportRowInput,
  ProviderStatus,
} from "../domain/types"
import { api } from "../lib/api"

export function SettingsPage({
  onProviderStatusChange,
}: {
  onProviderStatusChange: (status: ProviderStatus) => void
}) {
  const [settings, setSettings] = useState<EmailSettings | null>(null)
  const [status, setStatus] = useState<ProviderStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [smtpResult, setSmtpResult] = useState<{ ok: boolean; detail: string } | null>(null)
  const [notice, setNotice] = useState<{ tone: "green" | "red"; text: string } | null>(null)

  // Excel import state
  const [importRows, setImportRows] = useState<ExcelImportPreviewRow[]>([])
  const [importSummary, setImportSummary] = useState<{
    total: number
    matchedNew: number
    matchedUpdate: number
    unchanged: number
    invalidEmail: number
    unmatched: number
    ambiguous: number
    duplicateInFile: number
  } | null>(null)
  const [importing, setImporting] = useState(false)
  const [fileName, setFileName] = useState("")

  useEffect(() => {
    void (async () => {
      try {
        const res = await api.settings()
        setSettings(res.settings)
        setStatus(res.providerStatus)
        onProviderStatusChange(res.providerStatus)
      } catch (err) {
        setNotice({
          tone: "red",
          text: err instanceof Error ? err.message : "Failed to load settings.",
        })
      }
    })()
  }, [onProviderStatusChange])

  const handleSave = async () => {
    if (!settings) return
    setSaving(true)
    setNotice(null)
    try {
      const res = await api.saveSettings(settings)
      setSettings(res.settings)
      setStatus(res.providerStatus)
      onProviderStatusChange(res.providerStatus)
      setNotice({ tone: "green", text: "Settings saved to email_settings." })
    } catch (err) {
      setNotice({ tone: "red", text: err instanceof Error ? err.message : "Save failed." })
    } finally {
      setSaving(false)
    }
  }

  const handleVerifySmtp = async () => {
    setVerifying(true)
    setSmtpResult(null)
    try {
      const res = await api.verifySmtp()
      setSmtpResult({ ok: res.ok, detail: res.detail })
      setStatus(res.providerStatus)
      onProviderStatusChange(res.providerStatus)
    } catch (err) {
      setSmtpResult({
        ok: false,
        detail: err instanceof Error ? err.message : "SMTP check failed.",
      })
    } finally {
      setVerifying(false)
    }
  }

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setImporting(true)
    setNotice(null)
    try {
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: "array" })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" })

      const rows: ExcelImportRowInput[] = json.map((row) => {
        const keys = Object.keys(row)
        const nameKey =
          keys.find((k) => /name|customer|party|company/i.test(k)) ?? keys[0] ?? ""
        const emailKey = keys.find((k) => /email|mail/i.test(k)) ?? keys[1] ?? ""
        const notesKey = keys.find((k) => /note|remark/i.test(k))
        return {
          customerName: String(row[nameKey] ?? "").trim(),
          email: String(row[emailKey] ?? "").trim(),
          notes: notesKey ? String(row[notesKey] ?? "").trim() : undefined,
        }
      })

      const res = await api.previewImport(rows)
      setImportSummary(res.summary)
      setImportRows(res.rows)
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Failed to parse Excel file.",
      })
    } finally {
      setImporting(false)
      e.target.value = ""
    }
  }

  const handleCommitImport = async () => {
    const toSave = importRows
      .filter(
        (r) =>
          (r.status === "matched_new" || r.status === "matched_update") &&
          r.matchedCustomerId,
      )
      .map((r) => ({
        customerId: r.matchedCustomerId!,
        email: r.normalizedEmail,
      }))
    if (toSave.length === 0) return
    setImporting(true)
    setNotice(null)
    try {
      const res = await api.commitImport(toSave)
      setNotice({
        tone: "green",
        text: `Saved ${res.savedCount} contact email(s) into isolated email_contacts (batch ${res.batchId}). customers.email remains untouched.`,
      })
      setImportRows([])
      setImportSummary(null)
      setFileName("")
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Failed to commit import.",
      })
    } finally {
      setImporting(false)
    }
  }

  if (!settings) {
    return (
      <div className="py-14 text-center text-[13px] text-[var(--muted-foreground)]">
        Loading settings…
      </div>
    )
  }

  const commitCount = importSummary
    ? importSummary.matchedNew + importSummary.matchedUpdate
    : 0

  return (
    <div className="grid gap-5">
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

      {/* Provider & SMTP Status Check */}
      <Card>
        <CardHeader
          title="Mail Provider & Environment Status"
          subtitle="Credentials are kept strictly server-side in environment variables (never displayed here)"
          action={
            <Button size="sm" onClick={() => void handleVerifySmtp()} disabled={verifying}>
              <ShieldCheck className="h-3.5 w-3.5" />
              {verifying ? "Checking…" : "Verify Connection"}
            </Button>
          }
        />
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Zoho Mail SMTP</div>
            <div className="mt-1 flex items-center gap-2">
              <Badge tone={status?.zohoConfigured ? "green" : "amber"}>
                {status?.zohoConfigured ? "Configured" : "Missing env"}
              </Badge>
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              {status?.zohoHost}:{status?.zohoPort} {status?.zohoEmailMasked ? `· ${status.zohoEmailMasked}` : ""}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Gemini AI</div>
            <div className="mt-1">
              <Badge tone={status?.geminiConfigured ? "green" : "amber"}>
                {status?.geminiConfigured ? "Configured" : "Missing key"}
              </Badge>
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              Model: {status?.geminiModel}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Unsubscribe Signing</div>
            <div className="mt-1">
              <Badge tone={status?.unsubscribeSecretConfigured ? "green" : "amber"}>
                {status?.unsubscribeSecretConfigured ? "Secret set" : "Missing secret"}
              </Badge>
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              HMAC-SHA256 signed links
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Cron &amp; ZeptoMail</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone={status?.cronSecretConfigured ? "green" : "gray"}>
                Cron: {status?.cronSecretConfigured ? "Set" : "Off"}
              </Badge>
              <Badge tone={status?.zeptoConfigured ? "cyan" : "gray"}>
                Zepto: {status?.zeptoConfigured ? "Ready" : "Standby"}
              </Badge>
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              Active: {status?.activeProvider}
            </div>
          </div>
        </div>
        {smtpResult && (
          <div className="border-t border-[var(--border)] px-4 py-2.5 text-[12px]">
            <span className={smtpResult.ok ? "text-[var(--green-text)]" : "text-[var(--red-text)]"}>
              {smtpResult.ok ? "OK — " : "Failed — "}
              {smtpResult.detail}
            </span>
          </div>
        )}
      </Card>

      {/* Sending & Signature Settings */}
      <Card>
        <CardHeader
          title="Sending Limits & Company Signature"
          subtitle="Protects your Zoho Mail mailbox reputation and enforces cooldown gaps"
          action={
            <Button size="sm" variant="primary" onClick={() => void handleSave()} disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving…" : "Save Settings"}
            </Button>
          }
        />
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Daily Send Limit (Zoho Safety)
            </label>
            <input
              type="number"
              min={1}
              max={500}
              className="ob-input tabular-nums"
              value={settings.dailySendLimit}
              onChange={(e) =>
                setSettings({ ...settings, dailySendLimit: Number(e.target.value) || 30 })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Cooldown Gap (Days Between Emails)
            </label>
            <input
              type="number"
              min={0}
              max={180}
              className="ob-input tabular-nums"
              value={settings.cooldownDays}
              onChange={(e) =>
                setSettings({ ...settings, cooldownDays: Number(e.target.value) || 0 })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Delay Between Sends (ms)
            </label>
            <input
              type="number"
              min={250}
              max={30000}
              step={250}
              className="ob-input tabular-nums"
              value={settings.sendDelayMs}
              onChange={(e) =>
                setSettings({ ...settings, sendDelayMs: Number(e.target.value) || 2000 })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Sender Name
            </label>
            <input
              className="ob-input"
              value={settings.senderName}
              onChange={(e) => setSettings({ ...settings, senderName: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Reply-To Email
            </label>
            <input
              type="email"
              className="ob-input"
              placeholder="sales@yourdomain.in"
              value={settings.replyToEmail}
              onChange={(e) => setSettings({ ...settings, replyToEmail: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Public App Base URL (for Unsubscribe Links)
            </label>
            <input
              type="url"
              className="ob-input"
              placeholder="https://ob-mail-automation.vercel.app"
              value={settings.publicBaseUrl}
              onChange={(e) => setSettings({ ...settings, publicBaseUrl: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Company Name
            </label>
            <input
              className="ob-input"
              value={settings.companyName}
              onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Company Phone
            </label>
            <input
              className="ob-input"
              value={settings.companyPhone}
              onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Company Address
            </label>
            <input
              className="ob-input"
              value={settings.companyAddress}
              onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Default Signature
            </label>
            <textarea
              rows={3}
              className="ob-textarea"
              value={settings.emailSignatureText}
              onChange={(e) =>
                setSettings({ ...settings, emailSignatureText: e.target.value })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Unsubscribe Footer Text
            </label>
            <textarea
              rows={3}
              className="ob-textarea"
              value={settings.unsubscribeFooterText}
              onChange={(e) =>
                setSettings({ ...settings, unsubscribeFooterText: e.target.value })
              }
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[#101a2a] p-3 text-[12px]">
              <input
                type="checkbox"
                className="mt-0.5 accent-[#2854d7]"
                checked={settings.allowFinancialDataInAi}
                onChange={(e) =>
                  setSettings({ ...settings, allowFinancialDataInAi: e.target.checked })
                }
              />
              <span>
                <strong className="text-[var(--foreground)]">Allow optional financial figures in Gemini prompts</strong>
                <span className="block text-[11px] text-[var(--muted-foreground)]">
                  Keep OFF unless you specifically want Gemini drafts to reference invoice amounts. GST/rates remain excluded.
                </span>
              </span>
            </label>
          </div>
        </div>
      </Card>

      {/* Safe Excel Email Contact Importer */}
      <Card>
        <CardHeader
          title="Safe Excel Email Contact Import"
          subtitle="Matches customers by normalized name with preview before saving. Writes ONLY to isolated email_contacts (never alters customers.email)."
        />
        <div className="grid gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--input)] bg-[#0f1929] p-4">
            <div className="flex items-center gap-3">
              <FileSpreadsheet className="h-6 w-6 text-[var(--primary)]" />
              <div>
                <div className="text-[13px] font-medium text-[var(--foreground)]">
                  {fileName || "Upload .xlsx or .csv with Customer Name & Email columns"}
                </div>
                <div className="text-[11.5px] text-[var(--muted-foreground)]">
                  Columns auto-detected: Name / Customer / Party and Email / Mail
                </div>
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-[12.5px] font-medium text-[var(--foreground)] hover:bg-[#27364e]">
              <Upload className="h-3.5 w-3.5" />
              {importing ? "Reading…" : "Choose File"}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="sr-only"
                onChange={(e) => void handleFileUpload(e)}
              />
            </label>
          </div>

          {importSummary && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="green">New: {importSummary.matchedNew}</Badge>
                  <Badge tone="blue">Update: {importSummary.matchedUpdate}</Badge>
                  <Badge tone="gray">Unchanged: {importSummary.unchanged}</Badge>
                  <Badge tone="amber">Unmatched: {importSummary.unmatched}</Badge>
                  <Badge tone="red">Invalid: {importSummary.invalidEmail}</Badge>
                  {importSummary.ambiguous > 0 && (
                    <Badge tone="red">Ambiguous: {importSummary.ambiguous}</Badge>
                  )}
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={commitCount === 0 || importing}
                  onClick={() => void handleCommitImport()}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Save {commitCount} Contact(s) to email_contacts
                </Button>
              </div>

              <div className="data-table-wrap max-h-[340px] overflow-y-auto rounded-lg border border-[var(--border)]">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>File Name</th>
                      <th>Matched Customer</th>
                      <th>Email</th>
                      <th>Status</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 200).map((r) => (
                      <tr key={`${r.rowNumber}-${r.rawName}`}>
                        <td className="tabular-nums text-[var(--muted-foreground)]">{r.rowNumber}</td>
                        <td>{r.rawName || "—"}</td>
                        <td className="text-[var(--foreground)]">{r.matchedCustomerName || "—"}</td>
                        <td className="tabular-nums">{r.normalizedEmail || r.rawEmail || "—"}</td>
                        <td>
                          <Badge
                            tone={
                              r.status === "matched_new"
                                ? "green"
                                : r.status === "matched_update"
                                  ? "blue"
                                  : r.status === "unchanged"
                                    ? "gray"
                                    : r.status === "unmatched"
                                      ? "amber"
                                      : "red"
                            }
                          >
                            {r.status}
                          </Badge>
                        </td>
                        <td className="text-[11px] text-[var(--muted-foreground)]">
                          {r.reason || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}
