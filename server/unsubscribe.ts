import crypto from "node:crypto"
import { normalizeEmail } from "../src/domain/email-safety"

export interface UnsubscribePayload {
  email: string
  customerId?: string
  exp: number
}

const DEFAULT_TOKEN_TTL_DAYS = 365

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url")
}

function fromBase64Url(input: string): Buffer {
  return Buffer.from(input, "base64url")
}

function sign(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url")
}

/**
 * Generates an HMAC-SHA256 signed one-click unsubscribe token.
 * Contains normalized email, optional customerId, and expiration unix seconds.
 */
export function createUnsubscribeToken(
  input: { email: string; customerId?: string; ttlDays?: number },
  secret: string,
  nowMs: number = Date.now(),
): string {
  if (!secret || secret.length < 16) {
    throw new Error("UNSUBSCRIBE_SECRET must be configured (at least 16 characters).")
  }
  const email = normalizeEmail(input.email)
  if (!email) {
    throw new Error("Cannot sign unsubscribe token for empty email.")
  }
  const ttlDays = input.ttlDays ?? DEFAULT_TOKEN_TTL_DAYS
  const payload: UnsubscribePayload = {
    email,
    customerId: input.customerId?.trim() || undefined,
    exp: Math.floor(nowMs / 1000) + ttlDays * 86_400,
  }
  const encoded = toBase64Url(JSON.stringify(payload))
  const sig = sign(encoded, secret)
  return `${encoded}.${sig}`
}

/**
 * Verifies an unsubscribe token using constant-time HMAC comparison.
 */
export function verifyUnsubscribeToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): { valid: true; payload: UnsubscribePayload } | { valid: false; reason: string } {
  if (!secret || secret.length < 16) {
    return { valid: false, reason: "Unsubscribe secret not configured" }
  }
  const trimmed = (token ?? "").trim()
  const parts = trimmed.split(".")
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Malformed unsubscribe token" }
  }
  const [encoded, providedSig] = parts
  const expectedSig = sign(encoded, secret)

  const a = Buffer.from(providedSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Invalid unsubscribe signature" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(fromBase64Url(encoded).toString("utf8"))
  } catch {
    return { valid: false, reason: "Corrupted unsubscribe payload" }
  }

  if (!parsed || typeof parsed !== "object") {
    return { valid: false, reason: "Invalid unsubscribe payload" }
  }

  const record = parsed as Partial<UnsubscribePayload>
  const email = normalizeEmail(record.email)
  if (!email || typeof record.exp !== "number") {
    return { valid: false, reason: "Incomplete unsubscribe payload" }
  }

  if (Math.floor(nowMs / 1000) > record.exp) {
    return { valid: false, reason: "Unsubscribe link expired" }
  }

  return {
    valid: true,
    payload: {
      email,
      customerId: typeof record.customerId === "string" ? record.customerId : undefined,
      exp: record.exp,
    },
  }
}

export function buildUnsubscribeUrl(
  baseUrl: string,
  token: string,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "")
  return `${cleanBase}/api/unsubscribe?token=${encodeURIComponent(token)}`
}

export function buildUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  }
}
