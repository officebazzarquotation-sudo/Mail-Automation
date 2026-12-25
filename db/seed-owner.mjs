// Seeds or updates the Owner login in email_users using salted scrypt hashing.
// Reads OWNER_EMAIL, OWNER_NAME, OWNER_PASSWORD from env / .env.local.
// Never prints passwords or secrets.
import crypto from "node:crypto"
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

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex")
  const derived = crypto.scryptSync(password, salt, 64).toString("hex")
  return `scrypt$${salt}$${derived}`
}

loadEnvLocal()
const dbUrl = process.env.DATABASE_URL
const email = (process.env.OWNER_EMAIL || "").trim().toLowerCase()
const name = (process.env.OWNER_NAME || "Owner").trim()
const password = process.env.OWNER_PASSWORD || ""

if (!dbUrl || !email || !password) {
  console.error("Required env vars: DATABASE_URL, OWNER_EMAIL, OWNER_PASSWORD (and optional OWNER_NAME).")
  process.exit(1)
}
if (password.length < 10) {
  console.error("OWNER_PASSWORD must be at least 10 characters long.")
  process.exit(1)
}

async function main() {
  const sql = neon(dbUrl)
  const hash = hashPassword(password)
  const id = "owner-" + crypto.createHash("sha256").update(email).digest("hex").slice(0, 12)
  await sql`
    INSERT INTO email_users (id, email, name, role, password_hash, active, updated_at)
    VALUES (${id}, ${email}, ${name}, 'owner', ${hash}, true, now())
    ON CONFLICT (email) DO UPDATE SET
      name = EXCLUDED.name,
      password_hash = EXCLUDED.password_hash,
      active = true,
      updated_at = now()
  `
  console.log(`Owner account seeded/updated in email_users for ${email}.`)
}

main().catch((err) => {
  console.error("Seed failed:", err.message)
  process.exit(1)
})
