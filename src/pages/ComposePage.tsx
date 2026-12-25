import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { CheckCircle2, Eye, Send, ShieldCheck, Sparkles, TestTube2 } from "lucide-react"
import { Badge, Button, Card, CardHeader } from "../components/ui/primitives"
import {
  SEGMENT_META,
  TONE_OPTIONS,
  type EmailSettings,
  type EmailTemplate,
  type EmailTone,
} from "../domain/types"
import { api } from "../lib/api"

export function ComposePage({ ownerEmail }: { ownerEmail: string }) {
  const navigate = useNavigate()
  const [templates, setTemplates] = useState<EmailTemplate[]>([])
  const [settings, setSettings] = useState<EmailSettings | null>(null)
  const [templateId, setTemplateId] = useState("")
  const [segmentFilter, setSegmentFilter] = useState("grace_period")
  const [campaignName, setCampaignName] = useState("")
  const [occasion, setOccasion] = useState("")
  const [tone, setTone] = useState<EmailTone>("warm_professional")
  const [instructions, setInstructions] = useState("")
  const [includeFinancials, setIncludeFinancials] = useState(false)
  const [autoSend, setAutoSend] = useState(false)

  const [subject, setSubject] = useState("")
  const [bodyHtml, setBodyHtml] = useState("<p>Dear {{customer_name}},</p>\n<p>Hope all is well at your end.</p>")
  const [bodyText, setBodyText] = useState("Dear {{customer_name}},\n\nHope all is well at your end.")
  const [testRecipient, setTestRecipient] = useState(ownerEmail)
  const [previewTab, setPreviewTab] = useState<"visual" | "html" | "text">("visual")
  const [sampleName, setSampleName] = useState<string | null>(null)

  const [generating, setGenerating] = useState(false)
  const [testing, setTesting] = useState(false)
  const [queuing, setQueuing] = useState(false)
  const [notice, setNotice] = useState<{ tone: "green" | "red"; text: string } | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const [tplRes, setRes] = await Promise.all([api.templates(), api.settings()])
        setTemplates(tplRes.templates)
        setSettings(setRes.settings)
        if (tplRes.templates.length > 0) {
          const first = tplRes.templates[0]
          setTemplateId(first.id)
          setSegmentFilter(first.targetSegment === "all" ? "grace_period" : first.targetSegment)
          setTone(first.defaultTone)
          setSubject(first.subjectTemplate)
          setCampaignName(`${first.name} — ${new Date().toLocaleDateString("en-IN")}`)
        }
      } catch (err) {
        setNotice({
          tone: "red",
          text: err instanceof Error ? err.message : "Failed to load templates.",
        })
      }
    })()
  }, [])

  const selectedTemplate = templates.find((t) => t.id === templateId)

  const handleTemplateChange = (id: string) => {
    setTemplateId(id)
    const tpl = templates.find((t) => t.id === id)
    if (tpl) {
      setTone(tpl.defaultTone)
      if (tpl.targetSegment !== "all") setSegmentFilter(tpl.targetSegment)
      setSubject(tpl.subjectTemplate)
      setCampaignName(`${tpl.name} — ${new Date().toLocaleDateString("en-IN")}`)
    }
  }

  const handleGenerate = async () => {
    if (!templateId) return
    setGenerating(true)
    setNotice(null)
    try {
      const res = await api.generateDraft({
        templateId,
        segment: segmentFilter,
        occasion,
        tone,
        customInstructions: instructions,
        includeFinancials: Boolean(settings?.allowFinancialDataInAi && includeFinancials),
      })
      setSubject(res.draft.subject)
      setBodyHtml(res.draft.bodyHtml)
      setBodyText(res.draft.bodyText)
      setSampleName(res.sampleCustomer?.name ?? null)
      setPreviewTab("visual")
      setNotice({
        tone: "green",
        text: `Draft generated with ${res.draft.model}${res.sampleCustomer ? ` (personalized preview for ${res.sampleCustomer.name})` : ""}. Review before sending.`,
      })
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Gemini generation failed.",
      })
    } finally {
      setGenerating(false)
    }
  }

  const handleTestSend = async () => {
    if (!subject.trim() || !bodyHtml.trim()) {
      setNotice({ tone: "red", text: "Subject and email body are required before test sending." })
      return
    }
    setTesting(true)
    setNotice(null)
    try {
      const res = await api.testSend({
        to: testRecipient.trim() || ownerEmail,
        subject,
        bodyHtml,
        bodyText,
        isMarketing: selectedTemplate?.isMarketing ?? true,
      })
      setNotice({ tone: "green", text: `Test email sent to ${res.to}. Check your inbox & spam folder.` })
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Test send failed.",
      })
    } finally {
      setTesting(false)
    }
  }

  const handleQueueCampaign = async () => {
    if (!templateId || !campaignName.trim() || !subject.trim() || !bodyHtml.trim()) {
      setNotice({ tone: "red", text: "Please fill campaign name, template, subject, and body." })
      return
    }
    setQueuing(true)
    setNotice(null)
    try {
      const res = await api.createCampaign({
        name: campaignName.trim(),
        templateId,
        segmentFilter,
        occasion,
        tone,
        customInstructions: instructions,
        subject,
        bodyHtml,
        bodyText,
        autoSend,
        includeFinancials: Boolean(settings?.allowFinancialDataInAi && includeFinancials),
      })
      setNotice({
        tone: "green",
        text: `Campaign queued: ${res.queuedCount} eligible (${res.status}), ${res.skippedCount} skipped by suppression/cooldown.`,
      })
      setTimeout(() => navigate("/queue"), 900)
    } catch (err) {
      setNotice({
        tone: "red",
        text: err instanceof Error ? err.message : "Failed to queue campaign.",
      })
    } finally {
      setQueuing(false)
    }
  }

  const previewHtmlDoc = `<!doctype html><html><body style="margin:0;padding:18px;background:#f8fafc;font-family:Inter,system-ui,sans-serif;color:#1e293b;font-size:14px;line-height:1.55;"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:22px;">${bodyHtml.replace(/\{\{customer_name\}\}/g, sampleName || "Valued Customer").replace(/\{\{company_name\}\}/g, settings?.companyName || "Office Bazzar")}<hr style="border:0;border-top:1px solid #e2e8f0;margin:20px 0 12px;"/><p style="margin:0;font-size:11.5px;color:#64748b;">${settings?.unsubscribeFooterText || "Footer added automatically on send."}</p>${selectedTemplate?.isMarketing ? `<p style="margin:6px 0 0;font-size:11.5px;color:#2563eb;text-decoration:underline;">Unsubscribe in one click (signed link added automatically)</p>` : ""}</div></body></html>`

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left config panel */}
      <Card className="lg:col-span-5">
        <CardHeader
          title="Campaign & Gemini Prompt"
          subtitle="No invoice amounts or GST are sent to Gemini by default"
        />
        <div className="grid gap-3.5 p-4">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Template
            </label>
            <select
              className="ob-select"
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.isMarketing ? "(Marketing + Unsub)" : "(Service)"}
                </option>
              ))}
            </select>
            {selectedTemplate && (
              <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                {selectedTemplate.bodyInstructions}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Target Segment
            </label>
            <select
              className="ob-select"
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
            >
              {SEGMENT_META.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
              <option value="all">All Eligible Segments (excl. Repeat &lt;30d)</option>
            </select>
            {segmentFilter === "new_business" && (
              <p className="mt-1 text-[11px] text-[var(--amber-text)]">
                New Business auto-includes only customers with status &ldquo;verified&rdquo;.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
                Tone
              </label>
              <select
                className="ob-select"
                value={tone}
                onChange={(e) => setTone(e.target.value as EmailTone)}
              >
                {TONE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
                Occasion (optional)
              </label>
              <input
                type="text"
                className="ob-input"
                placeholder="e.g. Diwali, Pongal, New Year"
                value={occasion}
                onChange={(e) => setOccasion(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Custom Instructions for Gemini
            </label>
            <textarea
              rows={3}
              className="ob-textarea"
              placeholder="Any specific message, greeting, or catalogue offer to mention…"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Campaign Name
            </label>
            <input
              type="text"
              className="ob-input"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
            />
          </div>

          <div className="grid gap-2 rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <label className="flex items-start gap-2.5 text-[12px]">
              <input
                type="checkbox"
                className="mt-0.5 accent-[#2854d7]"
                checked={!autoSend}
                onChange={(e) => setAutoSend(!e.target.checked)}
              />
              <span>
                <strong className="text-[var(--foreground)]">Preview &amp; Approve Mode (Recommended)</strong>
                <span className="block text-[11px] text-[var(--muted-foreground)]">
                  Emails enter the Approval Queue before sending. Uncheck only to auto-approve this campaign.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px]">
              <input
                type="checkbox"
                className="mt-0.5 accent-[#2854d7]"
                disabled={!settings?.allowFinancialDataInAi}
                checked={Boolean(settings?.allowFinancialDataInAi && includeFinancials)}
                onChange={(e) => setIncludeFinancials(e.target.checked)}
              />
              <span>
                <strong className="text-[var(--foreground)]">Include financial figures in AI prompt</strong>
                <span className="block text-[11px] text-[var(--muted-foreground)]">
                  {settings?.allowFinancialDataInAi
                    ? "Enabled in Settings. Off by default per campaign."
                    : "Locked OFF globally in Settings to prevent financial leaks."}
                </span>
              </span>
            </label>
          </div>

          <Button variant="primary" onClick={() => void handleGenerate()} disabled={generating || !templateId}>
            <Sparkles className="h-4 w-4" />
            {generating ? "Drafting with Gemini…" : "Generate Draft with Gemini"}
          </Button>
        </div>
      </Card>

      {/* Right preview & editor panel */}
      <Card className="flex flex-col lg:col-span-7">
        <CardHeader
          title="Email Editor & Preview"
          subtitle="Use {{customer_name}}, {{city}}, {{company_name}} placeholders for personalization"
          action={
            <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[#0f1929] p-0.5">
              {(["visual", "html", "text"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPreviewTab(tab)}
                  className={`rounded px-2.5 py-1 text-[11.5px] font-medium capitalize ${
                    previewTab === tab
                      ? "bg-[#203b6a] text-white"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {tab === "visual" ? (
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3 w-3" /> Preview
                    </span>
                  ) : (
                    tab.toUpperCase()
                  )}
                </button>
              ))}
            </div>
          }
        />

        <div className="grid flex-1 gap-3.5 p-4">
          {notice && (
            <div
              className={`rounded-[7px] border px-3 py-2 text-[12px] ${
                notice.tone === "green"
                  ? "border-[#2f5e53] bg-[var(--green-bg)] text-[var(--green-text)]"
                  : "border-[#6e3545] bg-[var(--red-bg)] text-[var(--red-text)]"
              }`}
            >
              {notice.text}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--muted-foreground)]">
              Subject Line
            </label>
            <input
              type="text"
              className="ob-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          <div className="min-h-[290px]">
            {previewTab === "visual" ? (
              <iframe
                title="Email HTML preview"
                sandbox=""
                srcDoc={previewHtmlDoc}
                className="h-[310px] w-full rounded-[8px] border border-[var(--border)] bg-white"
              />
            ) : previewTab === "html" ? (
              <textarea
                rows={13}
                className="ob-textarea font-mono text-[12px]"
                value={bodyHtml}
                onChange={(e) => setBodyHtml(e.target.value)}
              />
            ) : (
              <textarea
                rows={13}
                className="ob-textarea font-mono text-[12px]"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
              />
            )}
          </div>

          {/* Test send row */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[#101a2a] p-3">
            <TestTube2 className="h-4 w-4 text-[var(--cyan-text)] shrink-0" />
            <input
              type="email"
              className="ob-input min-w-[200px] flex-1"
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="Your email for dry-run test"
            />
            <Button size="sm" onClick={() => void handleTestSend()} disabled={testing}>
              {testing ? "Sending test…" : "Send Test Email to Me"}
            </Button>
          </div>

          {/* Queue actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--muted-foreground)]">
              <ShieldCheck className="h-4 w-4 text-[var(--green-text)]" />
              <span>Hard suppression, unsubscribes &amp; {settings?.cooldownDays ?? 7}d cooldown enforced automatically.</span>
            </div>
            <div className="flex items-center gap-2">
              {selectedTemplate?.isMarketing && <Badge tone="blue">Signed Unsub Link</Badge>}
              <Button variant="primary" onClick={() => void handleQueueCampaign()} disabled={queuing}>
                {autoSend ? <Send className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {queuing
                  ? "Queueing…"
                  : autoSend
                    ? "Queue & Auto-Approve Campaign"
                    : "Queue for Approval"}
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  )
}
