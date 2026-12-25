// Applies ONLY db/migrations/2026-12-email-automation.sql (creates email_* tables only).
// Never prints DATABASE_URL or credentials.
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
const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
if (!dbUrl) {
  console.error("DATABASE_URL_UNPOOLED or DATABASE_URL is not set.")
  process.exit(1)
}

const migrationPath = path.resolve(process.cwd(), "db/migrations/2026-12-email-automation.sql")
const rawSql = fs.readFileSync(migrationPath, "utf8")

// Split safely on semicolons outside single-quoted literals / line comments
function splitStatements(text) {
  const out = []
  let buf = ""
  let inSingle = false
  let inLineComment = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false
        buf += ch
      }
      continue
    }
    if (!inSingle && ch === "-" && next === "-") {
      inLineComment = true
      i++
      continue
    }
    if (ch === "'" && text[i - 1] !== "\\") {
      if (inSingle && next === "'") {
        buf += "''"
        i++
        continue
      }
      inSingle = !inSingle
      buf += ch
      continue
    }
    if (!inSingle && ch === ";") {
      const stmt = buf.trim()
      if (stmt) out.push(stmt)
      buf = ""
      continue
    }
    buf += ch
  }
  const tail = buf.trim()
  if (tail) out.push(tail)
  return out
}

async function main() {
  const sql = neon(dbUrl)
  const statements = splitStatements(rawSql)
  console.log(`Applying ${statements.length} idempotent email_* statements...`)
  for (const stmt of statements) {
    await sql.query(stmt)
  }
  const created = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name LIKE 'email_%'
    ORDER BY table_name
  `
  console.log("Verified email_* tables:", created.map((r) => r.table_name).join(", "))
}

main().catch((err) => {
  console.error("Migration failed:", err.message)
  process.exit(1)
})
