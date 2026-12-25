import type {
  AuthUser,
  DashboardSummary,
  EmailCampaign,
  EmailLogItem,
  EmailQueueItem,
  EmailSettings,
  EmailTemplate,
  EmailTone,
  ExcelImportPreviewRow,
  ExcelImportRowInput,
  ProviderStatus,
  SegmentedCustomer,
  UnsubscribeEntry,
} from "../domain/types"

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  })

  const contentType = res.headers.get("content-type") ?? ""
  const data = contentType.includes("application/json")
    ? ((await res.json()) as Record<string, unknown>)
    : {}

  if (!res.ok) {
    const message =
      typeof data.error === "string" ? data.error : `Request failed (${res.status})`
    throw new ApiError(message, res.status)
  }
  return data as T
}

export const api = {
  me: () =>
    request<{ user: AuthUser; providerStatus: ProviderStatus }>("/auth/me"),
  login: (email: string, password: string) =>
    request<{ user: AuthUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),

  dashboard: () => request<DashboardSummary>("/dashboard"),

  audience: (params: {
    segment?: string
    email?: string
    verification?: string
    suppression?: string
    search?: string
  }) => {
    const qs = new URLSearchParams()
    if (params.segment) qs.set("segment", params.segment)
    if (params.email) qs.set("email", params.email)
    if (params.verification) qs.set("verification", params.verification)
    if (params.suppression) qs.set("suppression", params.suppression)
    if (params.search) qs.set("search", params.search)
    return request<{
      todayIst: string
      coverageThrough: string | null
      counts: Record<string, number>
      customers: SegmentedCustomer[]
    }>(`/audience?${qs.toString()}`)
  },

  templates: () => request<{ templates: EmailTemplate[] }>("/templates"),

  generateDraft: (payload: {
    templateId: string
    segment: string
    customerId?: string
    occasion: string
    tone: EmailTone
    customInstructions: string
    includeFinancials: boolean
  }) =>
    request<{
      draft: { subject: string; bodyHtml: string; bodyText: string; model: string }
      sampleCustomer: { id: string; name: string } | null
    }>("/compose/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testSend: (payload: {
    to?: string
    subject: string
    bodyHtml: string
    bodyText?: string
    isMarketing: boolean
  }) =>
    request<{ ok: boolean; to: string; messageId: string | null }>("/compose/test-send", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  campaigns: () => request<{ campaigns: EmailCampaign[] }>("/campaigns"),

  createCampaign: (payload: {
    name: string
    templateId: string
    segmentFilter: string
    customerIds?: string[]
    occasion: string
    tone: EmailTone
    customInstructions: string
    subject: string
    bodyHtml: string
    bodyText: string
    autoSend: boolean
    includeFinancials: boolean
  }) =>
    request<{
      campaignId: string
      queuedCount: number
      skippedCount: number
      status: string
    }>("/campaigns", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  queue: (params: { status?: string; campaignId?: string } = {}) => {
    const qs = new URLSearchParams()
    if (params.status) qs.set("status", params.status)
    if (params.campaignId) qs.set("campaignId", params.campaignId)
    return request<{ items: EmailQueueItem[] }>(`/queue?${qs.toString()}`)
  },

  updateQueueItem: (
    id: string,
    payload: {
      action?: "approve" | "reject" | "edit" | "retry"
      subject?: string
      bodyHtml?: string
      bodyText?: string
    },
  ) =>
    request<{ ok: boolean }>(`/queue/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  approveAll: (campaignId?: string) =>
    request<{ approvedCount: number }>("/queue/approve-all", {
      method: "POST",
      body: JSON.stringify({ campaignId }),
    }),

  processQueue: () =>
    request<{
      sent: number
      failed: number
      skipped: number
      deferred: number
      remainingQuota: number
      message: string
    }>("/queue/process", { method: "POST" }),

  logs: (status?: string) =>
    request<{ logs: EmailLogItem[] }>(
      `/logs${status && status !== "all" ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),

  unsubscribes: () => request<{ entries: UnsubscribeEntry[] }>("/unsubscribes"),
  addUnsubscribe: (email: string, reason: string) =>
    request<{ ok: boolean }>("/unsubscribes", {
      method: "POST",
      body: JSON.stringify({ email, reason }),
    }),

  settings: () =>
    request<{ settings: EmailSettings; providerStatus: ProviderStatus }>("/settings"),
  saveSettings: (patch: Partial<EmailSettings>) =>
    request<{ settings: EmailSettings; providerStatus: ProviderStatus }>("/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  verifySmtp: () =>
    request<{
      ok: boolean
      provider: string
      detail: string
      providerStatus: ProviderStatus
    }>("/settings/verify-smtp", { method: "POST" }),

  previewImport: (rows: ExcelImportRowInput[]) =>
    request<{
      summary: {
        total: number
        matchedNew: number
        matchedUpdate: number
        unchanged: number
        invalidEmail: number
        unmatched: number
        ambiguous: number
        duplicateInFile: number
      }
      rows: ExcelImportPreviewRow[]
    }>("/import/preview", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),

  commitImport: (entries: { customerId: string; email: string; notes?: string }[]) =>
    request<{ ok: boolean; batchId: string; savedCount: number }>("/import/commit", {
      method: "POST",
      body: JSON.stringify({ entries }),
    }),
}
