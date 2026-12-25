import crypto from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"

export const SESSION_COOKIE_NAME = "ob_mail_session"
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex")
  const derived = crypto.scryptSync(password, salt, 64).toString("hex")
  return `scrypt$${salt}$${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$")
  if (parts.length !== 3 || parts[0] !== "scrypt") return false
  const [, salt, expectedHex] = parts
  if (!salt || !expectedHex) return false
  try {
    const actual = crypto.scryptSync(password, salt, 64)
    const expected = Buffer.from(expectedHex, "hex")
    if (actual.length !== expected.length) return false
    return crypto.timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url")
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex")
}

export function sessionExpiresAt(nowMs: number = Date.now()): Date {
  return new Date(nowMs + SESSION_TTL_MS)
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie ?? ""
  const out: Record<string, string> = {}
  for (const part of header.split(";")) {
    const idx = part.indexOf("=")
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) out[key] = decodeURIComponent(val)
  }
  return out
}

export function setSessionCookie(
  res: ServerResponse,
  token: string,
  expiresAt: Date,
  isProd: boolean,
): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Expires=${expiresAt.toUTCString()}`,
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ]
  if (isProd) attrs.push("Secure")
  res.setHeader("Set-Cookie", attrs.join("; "))
}

export function clearSessionCookie(res: ServerResponse, isProd: boolean): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
  ]
  if (isProd) attrs.push("Secure")
  res.setHeader("Set-Cookie", attrs.join("; "))
}

export function verifyCronSecret(provided: string | undefined, expected: string): boolean {
  if (!expected || !provided) return false
  const cleanProvided = provided.replace(/^Bearer\s+/i, "").trim()
  const a = Buffer.from(cleanProvided)
  const b = Buffer.from(expected.trim())
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}
