import { useState, type ReactNode } from "react"
import { NavLink, useLocation } from "react-router-dom"
import {
  CheckSquare,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react"
import { businessToday, formatShortDate } from "../../domain/dates"
import type { AuthUser, ProviderStatus } from "../../domain/types"
import { Badge } from "../ui/primitives"

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/audience", label: "Audience & Segments", icon: Users },
  { to: "/compose", label: "AI Compose", icon: Sparkles },
  { to: "/queue", label: "Approval Queue", icon: CheckSquare },
  { to: "/logs", label: "Sent Logs", icon: History },
  { to: "/settings", label: "Settings & Import", icon: Settings },
]

const PAGE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/audience": "Audience & Segments",
  "/compose": "AI Compose & Templates",
  "/queue": "Approval Queue",
  "/logs": "Sent Logs & History",
  "/settings": "Settings & Email Import",
}

export function AppShell({
  user,
  providerStatus,
  onLogout,
  children,
}: {
  user: AuthUser
  providerStatus: ProviderStatus | null
  onLogout: () => void
  children: ReactNode
}) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const title = PAGE_TITLES[location.pathname] ?? "OB Mail Automation"
  const todayIst = businessToday()

  return (
    <div className="app-shell">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="flex h-[68px] items-center justify-between gap-2 border-b border-[#1d2b40] px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-[#2854d7] text-white">
              <Mail className="h-4 w-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13px] font-semibold text-[#f0f5fe]">
                OB Mail Automation
              </div>
              <div className="text-[9.5px] font-semibold tracking-[0.14em] text-[#8ba1c4] uppercase">
                Customer Email
              </div>
            </div>
          </div>
          <button
            type="button"
            className="grid h-7 w-7 place-items-center rounded-md text-[#9fb2cf] hover:bg-[#1b2b44] lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="mb-2 px-2.5 text-[10px] font-semibold tracking-[0.1em] text-[#7c92b4] uppercase">
            Workspace
          </div>
          <div className="grid gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>

        <div className="border-t border-[#1d2b40] p-3">
          <div className="rounded-lg border border-[#243652] bg-[#142238] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#b7c5d9]">Provider</span>
              <Badge tone={providerStatus?.zohoConfigured || providerStatus?.zeptoConfigured ? "green" : "amber"}>
                {providerStatus?.activeProvider === "zeptomail" ? "ZeptoMail" : "Zoho SMTP"}
              </Badge>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#8ba1c4]">
              <span>Gemini AI</span>
              <span className={providerStatus?.geminiConfigured ? "text-[var(--green-text)]" : "text-[var(--amber-text)]"}>
                {providerStatus?.geminiConfigured ? "Ready" : "Key needed"}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-[#e7eefb]">
                {user.name}
              </div>
              <div className="truncate text-[11px] text-[#8ba1c4]">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-[#9fb2cf] hover:bg-[#1b2b44] hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-10 flex h-[56px] items-center justify-between gap-3 border-b border-[var(--border)] bg-[#0f192a]/95 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="grid h-8 w-8 place-items-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[15px] font-semibold text-[var(--foreground)]">
              {title}
            </h1>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="hidden text-[12px] text-[var(--muted-foreground)] sm:inline tabular-nums">
              {formatShortDate(todayIst)} · IST
            </span>
            <Badge tone="blue">Read-Only OB Sync</Badge>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto max-w-[1380px]">{children}</div>
        </main>
      </div>
    </div>
  )
}
