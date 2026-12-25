export type SegmentKey =
  | "grace_period"
  | "current_fy_overdue"
  | "reactivation"
  | "repeat_development"
  | "new_business"
  | "active"

export type InternalSegmentKey = SegmentKey | "repeat_recent"

export type VerificationStatus =
  | "unverified"
  | "verified"
  | "invalid_contact"
  | "business_closed"
  | "do_not_contact"

export type TemplateCategory =
  | "grace_period"
  | "overdue"
  | "reactivation"
  | "repeat_checkin"
  | "festival"
  | "thank_you"
  | "custom"

export type EmailTone =
  | "warm_professional"
  | "friendly"
  | "formal"
  | "concise"
  | "festive"

export type CampaignStatus =
  | "draft"
  | "queued"
  | "sending"
  | "paused"
  | "completed"
  | "cancelled"

export type QueueStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "sending"
  | "sent"
  | "failed"
  | "skipped"

export type LogStatus = "sent" | "failed" | "skipped" | "test_sent" | "unsubscribed"

export type EmailProviderName = "zoho_smtp" | "zeptomail" | "dry_run"

export interface SegmentMeta {
  key: SegmentKey
  label: string
  shortLabel: string
  description: string
  tone: "amber" | "red" | "violet" | "cyan" | "blue" | "green"
}

export const SEGMENT_META: SegmentMeta[] = [
  {
    key: "grace_period",
    label: "Grace Period",
    shortLabel: "Grace (7d)",
    description: "3+ purchase dates, past Expected Purchase Date, within fixed 7 calendar days.",
    tone: "amber",
  },
  {
    key: "current_fy_overdue",
    label: "Current FY Overdue",
    shortLabel: "FY Overdue",
    description: "3+ purchase dates, day 8+ after Expected Purchase Date, last purchase in current FY.",
    tone: "red",
  },
  {
    key: "reactivation",
    label: "Customer Reactivation",
    shortLabel: "Reactivation",
    description: "3+ purchase dates, day 8+ overdue, last purchase in a previous FY.",
    tone: "violet",
  },
  {
    key: "repeat_development",
    label: "Repeat Purchase Development",
    shortLabel: "Repeat 30d+",
    description: "1–2 distinct purchase dates, 30+ days since last purchase (no predicted cycle).",
    tone: "cyan",
  },
  {
    key: "new_business",
    label: "New Business Development",
    shortLabel: "New Business",
    description: "0 recorded invoices (only verified contacts or manually selected recipients).",
    tone: "blue",
  },
  {
    key: "active",
    label: "Active Customers",
    shortLabel: "Active",
    description: "3+ purchase dates, Expected Purchase Date has not arrived yet.",
    tone: "green",
  },
]

export const SEGMENT_LABEL_MAP: Record<string, string> = {
  ...Object.fromEntries(SEGMENT_META.map((s) => [s.key, s.label])),
  repeat_recent: "Repeat (Under 30d)",
  all: "All Eligible Segments",
}

export const TONE_OPTIONS: { value: EmailTone; label: string }[] = [
  { value: "warm_professional", label: "Warm & Professional" },
  { value: "friendly", label: "Friendly & Conversational" },
  { value: "formal", label: "Formal B2B" },
  { value: "concise", label: "Short & Direct" },
  { value: "festive", label: "Festive & Appreciative" },
]

export interface AuthUser {
  id: string
  email: string
  name: string
  role: "owner"
}

export interface CustomerRecord {
  id: string
  name: string
  normalizedName: string
  city: string
  customerEmail: string
  overrideEmail: string | null
  overrideVerified: boolean
  effectiveEmail: string
  emailSource: "email_contacts" | "customers" | "none"
  verificationStatus: VerificationStatus
  contactSuspendedUntil: string | null
  autoFollowupDisabled: boolean
  billDates: string[]
  lastAmountPaise: number | null
  totalAmountPaise: number | null
  recentProductNames: string[]
  lastFollowUpDate: string | null
  lastFollowUpOutcome: string | null
}

export interface SegmentedCustomer {
  id: string
  name: string
  city: string
  effectiveEmail: string
  emailSource: "email_contacts" | "customers" | "none"
  overrideVerified: boolean
  verificationStatus: VerificationStatus
  contactSuspendedUntil: string | null
  autoFollowupDisabled: boolean
  segment: InternalSegmentKey
  distinctPurchaseDates: number
  lastPurchaseDate: string | null
  daysSinceLastPurchase: number | null
  medianCycleDays: number | null
  expectedPurchaseDate: string | null
  graceEndDate: string | null
  daysPastExpected: number
  overdueDays: number
  lastPurchaseFy: number | null
  isUnsubscribed: boolean
  suppressed: boolean
  suppressionReasons: string[]
  lastEmailSentAt: string | null
  recentProductNames: string[]
}

export interface EmailTemplate {
  id: string
  slug: string
  name: string
  category: TemplateCategory
  targetSegment: string
  defaultTone: EmailTone
  subjectTemplate: string
  bodyInstructions: string
  isMarketing: boolean
  active: boolean
}

export interface EmailSettings {
  dailySendLimit: number
  cooldownDays: number
  sendDelayMs: number
  senderName: string
  replyToEmail: string
  companyName: string
  companyAddress: string
  companyPhone: string
  emailSignatureText: string
  unsubscribeFooterText: string
  allowFinancialDataInAi: boolean
  autoSendDefault: boolean
  publicBaseUrl: string
  updatedAt?: string
}

export interface EmailCampaign {
  id: string
  name: string
  templateId: string | null
  templateName?: string
  segmentFilter: string
  occasion: string
  tone: EmailTone
  customInstructions: string
  autoSend: boolean
  includeFinancials: boolean
  status: CampaignStatus
  createdAt: string
  counts?: {
    total: number
    pendingApproval: number
    approved: number
    sent: number
    failed: number
    skipped: number
    rejected: number
  }
}

export interface EmailQueueItem {
  id: string
  campaignId: string
  campaignName?: string
  customerId: string
  recipientEmail: string
  recipientName: string
  segment: string
  templateId: string | null
  templateSlug?: string
  subject: string
  bodyHtml: string
  bodyText: string
  isMarketing: boolean
  status: QueueStatus
  suppressionReason: string | null
  scheduledFor: string
  attempts: number
  lastError: string | null
  approvedAt: string | null
  sentAt: string | null
  createdAt: string
}

export interface EmailLogItem {
  id: number
  queueId: string | null
  campaignId: string | null
  customerId: string | null
  recipientEmail: string
  subject: string
  templateSlug: string
  provider: EmailProviderName
  providerMessageId: string | null
  status: LogStatus
  reason: string | null
  errorMessage: string | null
  createdAt: string
}

export interface UnsubscribeEntry {
  id: number
  normalizedEmail: string
  customerId: string | null
  source: "one_click_link" | "manual"
  reason: string
  createdAt: string
}

export interface ProviderStatus {
  activeProvider: "zoho_smtp" | "zeptomail"
  zohoConfigured: boolean
  zohoHost: string
  zohoPort: number
  zohoEmailMasked: string | null
  geminiConfigured: boolean
  geminiModel: string
  zeptoConfigured: boolean
  cronSecretConfigured: boolean
  unsubscribeSecretConfigured: boolean
}

export interface DashboardSummary {
  todayIst: string
  coverageThrough: string | null
  currentFyLabel: string
  totalCustomers: number
  customersWithEmail: number
  suppressedCount: number
  unsubscribedCount: number
  pendingApprovalCount: number
  approvedQueueCount: number
  sentTodayCount: number
  dailySendLimit: number
  failedCount: number
  segmentCounts: Record<SegmentKey, number>
  recentCampaigns: EmailCampaign[]
  providerStatus: ProviderStatus
}

export interface ExcelImportRowInput {
  customerName: string
  email: string
  notes?: string
}

export interface ExcelImportPreviewRow {
  rowNumber: number
  rawName: string
  rawEmail: string
  normalizedName: string
  normalizedEmail: string
  status: "matched_new" | "matched_update" | "unchanged" | "invalid_email" | "unmatched" | "duplicate_in_file" | "ambiguous"
  matchedCustomerId?: string
  matchedCustomerName?: string
  existingEmail?: string
  existingSource?: "email_contacts" | "customers" | "none"
  reason?: string
}
