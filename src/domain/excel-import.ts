import { isValidEmail, normalizeCustomerName, normalizeEmail } from "./email-safety"
import type { ExcelImportPreviewRow, ExcelImportRowInput } from "./types"

export interface ExistingCustomerLookup {
  id: string
  name: string
  normalizedName: string
  customerEmail: string
  overrideEmail: string | null
}

/**
 * Safe Excel email matcher using normalized customer names.
 * Always produces a dry-run preview before saving to `email_contacts` only.
 */
export function previewExcelEmailImport(
  rows: ExcelImportRowInput[],
  customers: ExistingCustomerLookup[],
): ExcelImportPreviewRow[] {
  const byNormalized = new Map<string, ExistingCustomerLookup[]>()
  for (const c of customers) {
    const key = normalizeCustomerName(c.normalizedName || c.name)
    if (!key) continue
    const list = byNormalized.get(key) ?? []
    list.push(c)
    byNormalized.set(key, list)
  }

  const seenCustomerIds = new Set<string>()
  const preview: ExcelImportPreviewRow[] = []

  rows.forEach((row, index) => {
    const rowNumber = index + 2 // Excel row 1 is headers
    const rawName = (row.customerName ?? "").trim()
    const rawEmail = (row.email ?? "").trim()
    const normalizedName = normalizeCustomerName(rawName)
    const normalizedEmail = normalizeEmail(rawEmail)

    if (!isValidEmail(normalizedEmail)) {
      preview.push({
        rowNumber,
        rawName,
        rawEmail,
        normalizedName,
        normalizedEmail,
        status: "invalid_email",
        reason: rawEmail ? "Invalid email format" : "Missing email address",
      })
      return
    }

    const matches = normalizedName ? byNormalized.get(normalizedName) ?? [] : []
    if (matches.length === 0) {
      preview.push({
        rowNumber,
        rawName,
        rawEmail,
        normalizedName,
        normalizedEmail,
        status: "unmatched",
        reason: "No customer matched this normalized name",
      })
      return
    }

    if (matches.length > 1) {
      preview.push({
        rowNumber,
        rawName,
        rawEmail,
        normalizedName,
        normalizedEmail,
        status: "ambiguous",
        reason: `Multiple customers (${matches.length}) share this normalized name`,
      })
      return
    }

    const customer = matches[0]
    if (seenCustomerIds.has(customer.id)) {
      preview.push({
        rowNumber,
        rawName,
        rawEmail,
        normalizedName,
        normalizedEmail,
        status: "duplicate_in_file",
        matchedCustomerId: customer.id,
        matchedCustomerName: customer.name,
        reason: "Duplicate customer row in uploaded file",
      })
      return
    }
    seenCustomerIds.add(customer.id)

    const existingOverride = normalizeEmail(customer.overrideEmail)
    const existingCustomer = normalizeEmail(customer.customerEmail)
    const effectiveExisting = existingOverride || existingCustomer
    const existingSource = existingOverride
      ? "email_contacts"
      : existingCustomer
        ? "customers"
        : "none"

    if (effectiveExisting === normalizedEmail) {
      preview.push({
        rowNumber,
        rawName,
        rawEmail,
        normalizedName,
        normalizedEmail,
        status: "unchanged",
        matchedCustomerId: customer.id,
        matchedCustomerName: customer.name,
        existingEmail: effectiveExisting,
        existingSource,
        reason: "Already has this exact email",
      })
      return
    }

    preview.push({
      rowNumber,
      rawName,
      rawEmail,
      normalizedName,
      normalizedEmail,
      status: effectiveExisting ? "matched_update" : "matched_new",
      matchedCustomerId: customer.id,
      matchedCustomerName: customer.name,
      existingEmail: effectiveExisting || undefined,
      existingSource,
      reason: effectiveExisting
        ? "Will store new email in email_contacts (existing customers.email untouched)"
        : "Will save in email_contacts",
    })
  })

  return preview
}
