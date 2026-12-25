import type { EmailSender, OutboundEmailMessage, SendResult, VerifyConnectionResult } from "./types"

export interface ZeptoMailOptions {
  apiUrl: string
  apiKey: string
  fromEmail: string
}

/**
 * Modular Zoho ZeptoMail REST API sender adapter.
 * Switch EMAIL_PROVIDER=zeptomail + set ZEPTOMAIL_API_KEY when sending volume grows.
 */
export function createZeptoMailSender(options: ZeptoMailOptions): EmailSender {
  const configured = Boolean(options.apiUrl && options.apiKey && options.fromEmail)

  return {
    name: "zeptomail",
    isConfigured() {
      return configured
    },
    async verifyConnection(): Promise<VerifyConnectionResult> {
      if (!configured) {
        return {
          ok: false,
          provider: "zeptomail",
          detail: "ZEPTOMAIL_API_KEY or ZOHO_EMAIL is not configured.",
        }
      }
      return {
        ok: true,
        provider: "zeptomail",
        detail: "ZeptoMail API key is configured (endpoint validated on send).",
      }
    },
    async send(message: OutboundEmailMessage): Promise<SendResult> {
      if (!configured) {
        throw new Error("ZeptoMail is not configured (missing ZEPTOMAIL_API_KEY or ZOHO_EMAIL).")
      }
      const res = await fetch(options.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: options.apiKey.startsWith("Zoho-enczapikey ")
            ? options.apiKey
            : `Zoho-enczapikey ${options.apiKey}`,
        },
        body: JSON.stringify({
          from: { address: options.fromEmail, name: message.fromName },
          to: [{ email_address: { address: message.to } }],
          reply_to: message.replyTo ? [{ address: message.replyTo }] : undefined,
          subject: message.subject,
          htmlbody: message.html,
          textbody: message.text,
          mime_headers: message.headers,
        }),
      })

      if (!res.ok) {
        const body = await res.text().catch(() => "")
        throw new Error(`ZeptoMail API error (${res.status}): ${body.slice(0, 220)}`)
      }
      const data = (await res.json().catch(() => ({}))) as { data?: { message_id?: string }[] }
      return {
        provider: "zeptomail",
        messageId: data.data?.[0]?.message_id ?? null,
      }
    },
  }
}
