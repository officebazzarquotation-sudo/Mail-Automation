import { useEffect, useState } from "react"
import { Navigate, Route, Routes } from "react-router-dom"
import { AppShell } from "./components/layout/AppShell"
import type { AuthUser, ProviderStatus } from "./domain/types"
import { api } from "./lib/api"
import { AudiencePage } from "./pages/AudiencePage"
import { ComposePage } from "./pages/ComposePage"
import { DashboardPage } from "./pages/DashboardPage"
import { LoginPage } from "./pages/LoginPage"
import { LogsPage } from "./pages/LogsPage"
import { QueuePage } from "./pages/QueuePage"
import { SettingsPage } from "./pages/SettingsPage"

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null)
  const [checking, setChecking] = useState(true)

  const refreshAuth = async () => {
    try {
      const res = await api.me()
      setUser(res.user)
      setProviderStatus(res.providerStatus)
    } catch {
      setUser(null)
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    void refreshAuth()
  }, [])

  const handleLogout = async () => {
    await api.logout().catch(() => undefined)
    setUser(null)
  }

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--page)] text-[13px] text-[var(--muted-foreground)]">
        Loading workspace…
      </div>
    )
  }

  if (!user) {
    return <LoginPage onSuccess={() => void refreshAuth()} />
  }

  return (
    <AppShell
      user={user}
      providerStatus={providerStatus}
      onLogout={() => void handleLogout()}
    >
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/audience" element={<AudiencePage />} />
        <Route path="/compose" element={<ComposePage ownerEmail={user.email} />} />
        <Route path="/queue" element={<QueuePage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route
          path="/settings"
          element={<SettingsPage onProviderStatusChange={setProviderStatus} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  )
}
