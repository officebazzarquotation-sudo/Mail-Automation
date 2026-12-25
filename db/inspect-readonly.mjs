// Strictly READ-ONLY Neon schema & email coverage inspector.
// Reads DATABASE_URL from .env.local (never prints connection strings or secrets).
import fs from "node:fs"
import path from "node:path"
import { neon } from "@neondatabase/serverless"

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local")
  if (!fs.existsSync(envPath)) return
  for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    let val = line.slice(idx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!(key in process.env)) process.env[key] = val
  }
}

loadEnvLocal()
const dbUrl = process.env.DATABASE_URL
if (!dbUrl) {
  console.error("DATABASE_URL is not set in environment or .env.local.")
  process.exit(1)
}

const sql = neon(dbUrl)

const EXPECTED_TABLES = [
  "customers",
  "invoices",
  "invoice_items",
  "products",
  "product_categories",
  "customer_follow_up_meta",
  "follow_up_events",
  "report_coverage",
]

async function main() {
  const tables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `
  const tableNames = tables.map((r) => r.table_name)
  console.log("=== Public Tables Found ===")
  console.log(tableNames.join(", "))

  const emailTables = tableNames.filter((t) => t.startsWith("email_"))
  console.log("\n=== Existing email_* Tables ===")
  console.log(emailTables.length ? emailTables.join(", ") : "(none yet)")

  console.log("\n=== Reference Table Columns (Read-Only) ===")
  for (const tbl of EXPECTED_TABLES) {
    if (!tableNames.includes(tbl)) {
      console.log(`- ${tbl}: MISSING`)
      continue
    }
    const cols = await sql`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${tbl}
      ORDER BY ordinal_position
    `
    console.log(`\n[${tbl}] (${cols.length} cols)`)
    for (const c of cols) {
      console.log(`  - ${c.column_name}: ${c.data_type}${c.is_nullable === "NO" ? " NOT NULL" : ""}`)
    }
  }

  console.log("\n=== Coverage & Row Counts ===")
  if (tableNames.includes("report_coverage")) {
    const cov = await sql`SELECT report_type, coverage_start, covered_through FROM report_coverage ORDER BY report_type`
    console.table(cov)
  }

  if (tableNames.includes("customers")) {
    const [stats] = await sql`
      SELECT
        count(*)::int AS total_customers,
        count(*) FILTER (WHERE email IS NOT NULL AND trim(email) <> '')::int AS customers_with_email,
        count(*) FILTER (WHERE email IS NOT NULL AND trim(email) ~* '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$')::int AS valid_email_format
      FROM customers
    `
    console.log("Customers:", stats)
  }

  if (tableNames.includes("invoices")) {
    const [inv] = await sql`
      SELECT count(*)::int AS total_invoices,
             count(DISTINCT customer_id)::int AS customers_with_invoices,
             min(bill_date)::text AS earliest_bill_date,
             max(bill_date)::text AS latest_bill_date
      FROM invoices
    `
    console.log("Invoices:", inv)
  }

  if (tableNames.includes("customer_follow_up_meta")) {
    const meta = await sql`
      SELECT verification_status, count(*)::int AS count
      FROM customer_follow_up_meta
      GROUP BY verification_status
      ORDER BY count DESC
    `
    console.log("Verification statuses:", meta)
    const [sup] = await sql`
      SELECT
        count(*) FILTER (WHERE auto_followup_disabled = true)::int AS auto_disabled,
        count(*) FILTER (WHERE contact_suspended_until IS NOT NULL AND contact_suspended_until >= CURRENT_DATE)::int AS suspended
      FROM customer_follow_up_meta
    `
    console.log("Meta suppressions:", sup)
  }
}

main().catch((err) => {
  console.error("Read-only inspection failed:", err.message)
  process.exit(1)
})
