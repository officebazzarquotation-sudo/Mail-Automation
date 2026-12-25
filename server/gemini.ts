import { sanitizeEmailHtml } from "../src/domain/email-safety"
import type { EmailSettings, EmailTone, SegmentedCustomer } from "../src/domain/types"

export interface GenerateDraftInput {
  templateName: string
  templateInstructions: string
  subjectTemplate: string
  tone: EmailTone
  occasion: string
  customInstructions: string
  customer: Pick<
    SegmentedCustomer,
    | "name"
    | "city"
    | "segment"
    | "distinctPurchaseDates"
    | "lastPurchaseDate"
    | "daysSinceLastPurchase"
    | "medianCycleDays"
    | "expectedPurchaseDate"
    | "daysPastExpected"
    | "recentProductNames"
  >
  settings: Pick<EmailSettings, "companyName" | "senderName" | "emailSignatureText" | "allowFinancialDataInAi">
  includeFinancials: boolean
  financialSummary?: { lastAmountInr?: string; totalAmountInr?: string } | null
}

export interface GeneratedDraft {
  subject: string
  bodyHtml: string
  bodyText: string
  model: string
}

const TONE_GUIDANCE: Record<EmailTone, string> = {
  warm_professional: "Warm, respectful, concise Indian B2B tone — helpful and never pushy.",
  friendly: "Friendly, approachable, genuine relationship tone without slang.",
  formal: "Crisp, formal business correspondence suitable for procurement managers.",
  concise: "Very short (60-90 words), direct, easy to reply to quickly.",
  festive: "Warm celebratory greeting, tasteful and non-salesy.",
}

export function buildGeminiPrompt(input: GenerateDraftInput): string {
  const allowFinancials = Boolean(input.settings.allowFinancialDataInAi && input.includeFinancials)
  const lines: string[] = [
    `You are drafting a personalized B2B customer email for ${input.settings.companyName}.`,
    `Return ONLY valid JSON with exact keys: "subject", "bodyHtml", "bodyText".`,
    `Do NOT wrap in markdown code fences. Do NOT include <html>, <head>, <body>, or <style> tags in bodyHtml — only simple semantic HTML (<p>, <br>, <ul>, <li>, <strong>).`,
    `Keep the email authentic, human, and concise (80–150 words). Never sound robotic or spammy.`,
    `Do NOT include an unsubscribe link or legal footer (our system appends that automatically).`,
    `Do NOT invent fake discounts, prices, GST numbers, or invoice numbers.`,
    ``,
    `TEMPLATE: ${input.templateName}`,
    `TEMPLATE INSTRUCTIONS: ${input.templateInstructions}`,
    `SUGGESTED SUBJECT HINT: ${input.subjectTemplate || "(none)"}`,
    `TONE: ${TONE_GUIDANCE[input.tone] ?? TONE_GUIDANCE.warm_professional}`,
  ]

  if (input.occasion.trim()) {
    lines.push(`OCCASION / SUBJECT CONTEXT: ${input.occasion.trim()}`)
  }
  if (input.customInstructions.trim()) {
    lines.push(`OWNER INSTRUCTIONS: ${input.customInstructions.trim()}`)
  }

  lines.push(``, `CUSTOMER CONTEXT (NON-FINANCIAL):`)
  lines.push(`- Customer Name: ${input.customer.name}`)
  if (input.customer.city) lines.push(`- City: ${input.customer.city}`)
  lines.push(`- Relationship Segment: ${input.customer.segment}`)
  lines.push(`- Distinct Purchase Dates: ${input.customer.distinctPurchaseDates}`)
  if (input.customer.lastPurchaseDate) {
    lines.push(`- Last Purchase Date: ${input.customer.lastPurchaseDate}`)
  }
  if (input.customer.daysSinceLastPurchase !== null) {
    lines.push(`- Days Since Last Purchase: ${input.customer.daysSinceLastPurchase}`)
  }
  if (input.customer.segment === "grace_period") {
    lines.push(`- NOTE: Within fixed 7-day grace window. NEVER call them "overdue" or pushy.`)
  }
  if (input.customer.recentProductNames.length > 0) {
    lines.push(`- Example Items Purchased (names only, no prices/GST): ${input.customer.recentProductNames.slice(0, 5).join(", ")}`)
  }

  // Strictly block financial figures unless BOTH global setting AND campaign toggle allow it.
  if (allowFinancials && input.financialSummary) {
    lines.push(`- Last Invoice Amount (Owner opted in): ${input.financialSummary.lastAmountInr ?? "N/A"}`)
  } else {
    lines.push(`- FINANCIAL DATA POLICY: Strictly omitted. Do NOT mention any rupee amounts, GST, or rates.`)
  }

  lines.push(
    ``,
    `SIGN-OFF TO USE:`,
    input.settings.emailSignatureText || `Warm regards,\n${input.settings.senderName}`,
  )

  return lines.join("\n")
}

export function extractJsonObject(raw: string): { subject: string; bodyHtml: string; bodyText: string } {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim()
  const parsed = JSON.parse(cleaned) as Partial<{
    subject: string
    bodyHtml: string
    bodyText: string
  }>
  if (!parsed.subject || (!parsed.bodyHtml && !parsed.bodyText)) {
    throw new Error("Gemini response missing subject or body fields.")
  }
  const bodyText = (parsed.bodyText ?? "").trim()
  const bodyHtml = sanitizeEmailHtml(
    parsed.bodyHtml?.trim() ||
      bodyText
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
        .join("\n"),
  )
  return {
    subject: String(parsed.subject).trim().slice(0, 180),
    bodyHtml,
    bodyText: bodyText || bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
  }
}

export async function generateEmailWithGemini(
  input: GenerateDraftInput,
  options: { apiKey: string; model: string },
): Promise<GeneratedDraft> {
  if (!options.apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.")
  }
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`
  const prompt = buildGeminiPrompt(input)

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": options.apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        responseMimeType: "application/json",
      },
    }),
  })

  if (!response.ok) {
    const errText = await response.text().catch(() => "")
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 220)}`)
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[]
  }
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? ""
  if (!text) {
    throw new Error("Gemini returned an empty response.")
  }

  const parsed = extractJsonObject(text)
  return {
    ...parsed,
    model: options.model,
  }
}
