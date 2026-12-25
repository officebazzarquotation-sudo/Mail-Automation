import type { EmailProviderName } from "../../src/domain/types"

export interface OutboundEmailMessage {
  to: string
  fromName: string
  replyTo?: string
  subject: string
  html: string
  text: string
  headers?: Record<string, string>
}

export interface SendResult {
  provider: EmailProviderName
  messageId: string | null
}

export interface VerifyConnectionResult {
  ok: boolean
  provider: EmailProviderName
  detail: string
}

export interface EmailSender {
  readonly name: EmailProviderName
  isConfigured(): boolean
  verifyConnection(): Promise<VerifyConnectionResult>
  send(message: OutboundEmailMessage): Promise<SendResult>
}
