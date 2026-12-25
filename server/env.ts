import { maskEmail } from "../src/domain/email-safety"
import type { ProviderStatus } from "../src/domain/types"

export interface ServerConfig {
  databaseUrl: string
  geminiApiKey: string
  geminiModel: string
  emailProvider: "zoho_smtp" | "zeptomail"
  zohoEmail: string
  zohoAppPassword: string
  zohoSmtpHost: string
  zohoSmtpPort: number
  zohoFromName: string
  zeptoApiUrl: string
  zeptoApiKey: string
  unsubscribeSecret: string
  cronSecret: string
  publicBaseUrl: string
  isProd: boolean
}

export function readServerConfig(): ServerConfig {
  const providerRaw = (process.env.EMAIL_PROVIDER ?? "zoho_smtp").trim().toLowerCase()
  const emailProvider: "zoho_smtp" | "zeptomail" =
    providerRaw === "zeptomail" ? "zeptomail" : "zoho_smtp"
  const portRaw = Number(process.env.ZOHO_SMTP_PORT ?? "465")

  return {
    databaseUrl: (process.env.DATABASE_URL ?? "").trim(),
    geminiApiKey: (process.env.GEMINI_API_KEY ?? "").trim(),
    geminiModel: (process.env.GEMINI_MODEL ?? "gemini-2.5-flash").trim() || "gemini-2.5-flash",
    emailProvider,
    zohoEmail: (process.env.ZOHO_EMAIL ?? "").trim(),
    zohoAppPassword: (process.env.ZOHO_APP_PASSWORD ?? "").trim(),
    zohoSmtpHost: (process.env.ZOHO_SMTP_HOST ?? "smtp.zoho.in").trim() || "smtp.zoho.in",
    zohoSmtpPort: Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 465,
    zohoFromName: (process.env.ZOHO_FROM_NAME ?? "Office Bazzar").trim() || "Office Bazzar",
    zeptoApiUrl:
      (process.env.ZEPTOMAIL_API_URL ?? "https://api.zeptomail.in/v1.1/email").trim() ||
      "https://api.zeptomail.in/v1.1/email",
    zeptoApiKey: (process.env.ZEPTOMAIL_API_KEY ?? "").trim(),
    unsubscribeSecret: (process.env.UNSUBSCRIBE_SECRET ?? "").trim(),
    cronSecret: (process.env.CRON_SECRET ?? "").trim(),
    publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, ""),
    isProd: process.env.NODE_ENV === "production" || process.env.VERCEL === "1",
  }
}

export function buildProviderStatus(cfg: ServerConfig): ProviderStatus {
  return {
    activeProvider: cfg.emailProvider,
    zohoConfigured: Boolean(cfg.zohoEmail && cfg.zohoAppPassword),
    zohoHost: cfg.zohoSmtpHost,
    zohoPort: cfg.zohoSmtpPort,
    zohoEmailMasked: cfg.zohoEmail ? maskEmail(cfg.zohoEmail) : null,
    geminiConfigured: Boolean(cfg.geminiApiKey),
    geminiModel: cfg.geminiModel,
    zeptoConfigured: Boolean(cfg.zeptoApiKey),
    cronSecretConfigured: Boolean(cfg.cronSecret),
    unsubscribeSecretConfigured: Boolean(cfg.unsubscribeSecret),
  }
}
