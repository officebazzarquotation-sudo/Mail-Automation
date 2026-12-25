import { describe, expect, it } from "vitest"
import { hashPassword, verifyCronSecret, verifyPassword } from "../server/auth"
import { buildGeminiPrompt } from "../server/gemini"
import { previewExcelEmailImport } from "../src/domain/excel-import"

describe("Auth, Gemini financial guard, and Excel email importer", () => {
  it("hashes and verifies passwords with salted scrypt", () => {
    const hash1 = hashPassword("StrongPass!2026")
    const hash2 = hashPassword("StrongPass!2026")
    expect(hash1).not.toBe(hash2)
    expect(verifyPassword("StrongPass!2026", hash1)).toBe(true)
    expect(verifyPassword("WrongPassword", hash1)).toBe(false)
  })

  it("verifies CRON_SECRET safely with Bearer prefix support", () => {
    expect(verifyCronSecret("Bearer secret-12345", "secret-12345")).toBe(true)
    expect(verifyCronSecret("Bearer wrong", "secret-12345")).toBe(false)
    expect(verifyCronSecret(undefined, "secret-12345")).toBe(false)
  })

  it("omits financial data from Gemini prompt unless BOTH global & campaign toggles are enabled", () => {
    const base = {
      templateName: "Grace Period Gentle Reminder",
      templateInstructions: "Warm check-in",
      subjectTemplate: "Hello",
      tone: "warm_professional" as const,
      occasion: "",
      customInstructions: "",
      customer: {
        name: "Acme Traders",
        city: "Chennai",
        segment: "grace_period" as const,
        distinctPurchaseDates: 4,
        lastPurchaseDate: "2026-10-01",
        daysSinceLastPurchase: 32,
        medianCycleDays: 30,
        expectedPurchaseDate: "2026-10-31",
        daysPastExpected: 2,
        recentProductNames: ["A4 Copier Paper"],
      },
      financialSummary: { lastAmountInr: "₹45,000" },
    }

    const locked = buildGeminiPrompt({
      ...base,
      settings: {
        companyName: "Office Bazzar",
        senderName: "OB Team",
        emailSignatureText: "Regards",
        allowFinancialDataInAi: false,
      },
      includeFinancials: true,
    })
    expect(locked).not.toContain("₹45,000")

    const optedIn = buildGeminiPrompt({
      ...base,
      settings: {
        companyName: "Office Bazzar",
        senderName: "OB Team",
        emailSignatureText: "Regards",
        allowFinancialDataInAi: true,
      },
      includeFinancials: true,
    })
    expect(optedIn).toContain("₹45,000")
  })

  it("matches Excel email rows by normalized name without touching unmatched or invalid rows", () => {
    const existing = [
      {
        id: "c1",
        name: "Sri Lakshmi & Co.",
        normalizedName: "sri lakshmi and co",
        customerEmail: "",
        overrideEmail: null,
      },
      {
        id: "c2",
        name: "Alpha Office Mart",
        normalizedName: "alpha office mart",
        customerEmail: "old@alpha.in",
        overrideEmail: null,
      },
    ]

    const preview = previewExcelEmailImport(
      [
        { customerName: "SRI LAKSHMI & CO", email: "purchase@slco.in" },
        { customerName: "Alpha Office Mart", email: "accounts@alpha.in" },
        { customerName: "Alpha Office Mart", email: "dup@alpha.in" },
        { customerName: "Unknown Buyer", email: "buyer@unknown.in" },
        { customerName: "Sri Lakshmi & Co.", email: "bad-email" },
      ],
      existing,
    )

    expect(preview[0].status).toBe("matched_new")
    expect(preview[0].matchedCustomerId).toBe("c1")
    expect(preview[1].status).toBe("matched_update")
    expect(preview[2].status).toBe("duplicate_in_file")
    expect(preview[3].status).toBe("unmatched")
    expect(preview[4].status).toBe("invalid_email")
  })
})
