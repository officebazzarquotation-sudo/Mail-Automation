import { useState, type FormEvent } from "react"
import { Lock, Mail } from "lucide-react"
import { Button, Card } from "../components/ui/primitives"
import { api } from "../lib/api"

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      await api.login(email.trim(), password)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--page)] px-4">
      <div className="w-full max-w-[390px]">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[9px] bg-[#2854d7] text-white">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[16px] font-semibold text-[var(--foreground)]">
              OB Mail Automation
            </h1>
            <p className="text-[12px] text-[var(--muted-foreground)]">
              Isolated owner login · Zoho Mail &amp; Gemini workspace
            </p>
          </div>
        </div>

        <Card className="p-5">
          <form onSubmit={handleSubmit} className="grid gap-4">
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-[12px] font-medium text-[var(--muted-foreground)]">
                Owner Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                className="ob-input"
                placeholder="owner@yourdomain.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-[12px] font-medium text-[var(--muted-foreground)]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                className="ob-input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {error && (
              <div className="rounded-[7px] border border-[#6e3545] bg-[var(--red-bg)] px-3 py-2 text-[12px] text-[var(--red-text)]">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" disabled={loading} className="w-full py-2.5">
              <Lock className="h-3.5 w-3.5" />
              {loading ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </Card>

        <p className="mt-4 text-center text-[11.5px] text-[var(--muted-foreground)]">
          Authenticated against isolated <code className="text-[11px] text-[var(--foreground)]">email_users</code> table.
          OB Analytical Software tables remain read-only.
        </p>
      </div>
    </div>
  )
}
