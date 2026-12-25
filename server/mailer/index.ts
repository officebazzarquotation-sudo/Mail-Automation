import { sanitizeEmailHtml } from "../../src/domain/email-safety"
import type { EmailSettings } from "../../src/domain/types"
import type { ServerConfig } from "../env"
import { buildUnsubscribeHeaders, buildUnsubscribeUrl, createUnsubscribeToken } from "../unsubscribe"
import type { EmailSender } from "./types"
import { createZeptoMailSender } from "./zeptomail"
import { createZohoSmtpSender } from "./zoho-smtp"

export function createEmailSender(cfg: ServerConfig): EmailSender {
  if (cfg.emailProvider === "zeptomail") {
    return createZeptoMailSender({
      apiUrl: cfg.zeptoApiUrl,
      apiKey: cfg.zeptoApiKey,
      fromEmail: cfg.zohoEmail,
    })
  }
  return createZohoSmtpSender({
    host: cfg.zohoSmtpHost,
    port: cfg.zohoSmtpPort,
    email: cfg.zohoEmail,
    appPassword: cfg.zohoAppPassword,
  })
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/**
 * Wraps email body with a clean B2B HTML shell, company footer, and signed
 * one-click unsubscribe link (mandatory for marketing / wishes emails).
 */
export function renderOutboundEmail(input: {
  bodyHtml: string
  bodyText: string
  recipientEmail: string
  customerId?: string
  isMarketing: boolean
  settings: Pick<
    EmailSettings,
    "companyName" | "companyAddress" | "companyPhone" | "unsubscribeFooterText" | "publicBaseUrl"
  >
  publicBaseUrlFallback: string
  unsubscribeSecret: string
}): { html: string; text: string; headers: Record<string, string> } {
  const safeBody = sanitizeEmailHtml(input.bodyHtml)
  const baseUrl = (input.settings.publicBaseUrl || input.publicBaseUrlFallback || "").replace(/\/+$/, "")
  const headers: Record<string, string> = {}

  let unsubscribeHtml = ""
  let unsubscribeText = ""

  if (input.isMarketing && baseUrl && input.unsubscribeSecret.length >= 16) {
    const token = createUnsubscribeToken(
      { email: input.recipientEmail, customerId: input.customerId },
      input.unsubscribeSecret,
    )
    const unsubUrl = buildUnsubscribeUrl(baseUrl, token)
    Object.assign(headers, buildUnsubscribeHeaders(unsubUrl))
    unsubscribeHtml = `<p style="margin:8px 0 0;font-size:12px;color:#64748b;">No longer wish to receive updates or wishes? <a href="${escapeHtml(unsubUrl)}" style="color:#2563eb;text-decoration:underline;">Unsubscribe in one click</a>.</p>`
    unsubscribeText = `\n\nUnsubscribe: ${unsubUrl}`
  }

  const companyDetails = [
    input.settings.companyName,
    input.settings.companyAddress,
    input.settings.companyPhone ? `Phone: ${input.settings.companyPhone}` : "",
  ]
    .filter(Boolean)
    .join(" · ")

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px 16px;background:#f8fafc;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;line-height:1.6;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:28px 28px 22px;">
      <div style="font-size:14px;color:#1e293b;">${safeBody}</div>
      <hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0 14px;" />
      <p style="margin:0;font-size:12px;color:#64748b;">${escapeHtml(input.settings.unsubscribeFooterText)}</p>
      <p style="margin:4px 0 0;font-size:12px;color:#94a3b8;">${escapeHtml(companyDetails)}</p>
      ${unsubscribeHtml}
    </div>
  </body>
</html>`

  const text = `${input.bodyText.trim()}\n\n---\n${input.settings.unsubscribeFooterText}\n${companyDetails}${unsubscribeText}`

  return { html, text, headers }
}
