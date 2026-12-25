import nodemailer from "nodemailer"
import type { EmailSender, OutboundEmailMessage, SendResult, VerifyConnectionResult } from "./types"

export interface ZohoSmtpOptions {
  host: string
  port: number
  email: string
  appPassword: string
}

export function createZohoSmtpSender(options: ZohoSmtpOptions): EmailSender {
  const configured = Boolean(options.host && options.port && options.email && options.appPassword)

  function createTransport() {
    return nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.port === 465,
      auth: {
        user: options.email,
        pass: options.appPassword,
      },
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
      socketTimeout: 20_000,
    })
  }

  return {
    name: "zoho_smtp",
    isConfigured() {
      return configured
    },
    async verifyConnection(): Promise<VerifyConnectionResult> {
      if (!configured) {
        return {
          ok: false,
          provider: "zoho_smtp",
          detail: "ZOHO_EMAIL or ZOHO_APP_PASSWORD is not configured.",
        }
      }
      const transporter = createTransport()
      try {
        await transporter.verify()
        return {
          ok: true,
          provider: "zoho_smtp",
          detail: `Connected to ${options.host}:${options.port} (${options.port === 465 ? "SSL" : "TLS"}).`,
        }
      } catch (err) {
        return {
          ok: false,
          provider: "zoho_smtp",
          detail: err instanceof Error ? err.message : "Zoho SMTP verification failed.",
        }
      } finally {
        transporter.close()
      }
    },
    async send(message: OutboundEmailMessage): Promise<SendResult> {
      if (!configured) {
        throw new Error("Zoho Mail SMTP is not configured (missing ZOHO_EMAIL or ZOHO_APP_PASSWORD).")
      }
      const transporter = createTransport()
      try {
        const info = await transporter.sendMail({
          from: {
            name: message.fromName,
            address: options.email,
          },
          to: message.to,
          replyTo: message.replyTo || options.email,
          subject: message.subject,
          html: message.html,
          text: message.text,
          headers: message.headers,
        })
        return {
          provider: "zoho_smtp",
          messageId: info.messageId ?? null,
        }
      } finally {
        transporter.close()
      }
    },
  }
}
