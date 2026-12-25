import { describe, expect, it } from "vitest"
import {
  buildUnsubscribeHeaders,
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../server/unsubscribe"

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef"

describe("Signed one-click unsubscribe tokens", () => {
  it("creates and verifies a valid HMAC-SHA256 token", () => {
    const now = Date.parse("2026-12-25T06:00:00Z")
    const token = createUnsubscribeToken(
      { email: "Customer@Example.IN", customerId: "cust-42", ttlDays: 30 },
      TEST_SECRET,
      now,
    )
    const verified = verifyUnsubscribeToken(token, TEST_SECRET, now + 1000)
    expect(verified.valid).toBe(true)
    if (verified.valid) {
      expect(verified.payload.email).toBe("customer@example.in")
      expect(verified.payload.customerId).toBe("cust-42")
    }
  })

  it("rejects tampered payloads and wrong secrets", () => {
    const now = Date.parse("2026-12-25T06:00:00Z")
    const token = createUnsubscribeToken({ email: "a@b.com" }, TEST_SECRET, now)
    const [, sig] = token.split(".")
    const forgedPayload = Buffer.from(
      JSON.stringify({ email: "victim@b.com", exp: Math.floor(now / 1000) + 9999 }),
    ).toString("base64url")

    expect(verifyUnsubscribeToken(`${forgedPayload}.${sig}`, TEST_SECRET, now).valid).toBe(false)
    expect(verifyUnsubscribeToken(token, "different-secret-key-value-12345", now).valid).toBe(false)
  })

  it("rejects expired tokens", () => {
    const now = Date.parse("2026-12-25T06:00:00Z")
    const token = createUnsubscribeToken({ email: "a@b.com", ttlDays: 1 }, TEST_SECRET, now)
    const expired = verifyUnsubscribeToken(token, TEST_SECRET, now + 2 * 86_400_000)
    expect(expired.valid).toBe(false)
  })

  it("builds RFC 8058 one-click headers cleanly", () => {
    const url = buildUnsubscribeUrl("https://mail.example.in/", "tok.sig")
    expect(url).toBe("https://mail.example.in/api/unsubscribe?token=tok.sig")
    const headers = buildUnsubscribeHeaders(url)
    expect(headers["List-Unsubscribe"]).toBe(`<${url}>`)
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
  })
})
