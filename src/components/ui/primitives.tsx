import type { ButtonHTMLAttributes, ReactNode } from "react"
import { clsx } from "clsx"
import { X } from "lucide-react"
import { SEGMENT_LABEL_MAP, SEGMENT_META } from "../../domain/types"

export type BadgeTone = "blue" | "violet" | "green" | "cyan" | "amber" | "red" | "gray"

const BADGE_STYLES: Record<BadgeTone, string> = {
  blue: "bg-[var(--blue-bg)] text-[var(--blue-text)]",
  violet: "bg-[var(--violet-bg)] text-[var(--violet-text)]",
  green: "bg-[var(--green-bg)] text-[var(--green-text)]",
  cyan: "bg-[var(--cyan-bg)] text-[var(--cyan-text)]",
  amber: "bg-[var(--amber-bg)] text-[var(--amber-text)]",
  red: "bg-[var(--red-bg)] text-[var(--red-text)]",
  gray: "bg-[var(--gray-bg)] text-[var(--gray-text)]",
}

export function Badge({
  tone = "gray",
  children,
  className,
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        BADGE_STYLES[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function SegmentBadge({ segment }: { segment: string }) {
  const meta = SEGMENT_META.find((s) => s.key === segment)
  return (
    <Badge tone={meta?.tone ?? "gray"}>
      {meta?.shortLabel ?? SEGMENT_LABEL_MAP[segment] ?? segment}
    </Badge>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: BadgeTone; label: string }> = {
    pending_approval: { tone: "amber", label: "Pending Approval" },
    approved: { tone: "blue", label: "Approved" },
    sending: { tone: "cyan", label: "Sending" },
    sent: { tone: "green", label: "Sent" },
    test_sent: { tone: "cyan", label: "Test Sent" },
    failed: { tone: "red", label: "Failed" },
    skipped: { tone: "gray", label: "Skipped" },
    rejected: { tone: "gray", label: "Rejected" },
    unsubscribed: { tone: "red", label: "Unsubscribed" },
    queued: { tone: "blue", label: "Queued" },
    completed: { tone: "green", label: "Completed" },
    paused: { tone: "amber", label: "Paused" },
    draft: { tone: "gray", label: "Draft" },
    cancelled: { tone: "gray", label: "Cancelled" },
  }
  const entry = map[status] ?? { tone: "gray" as BadgeTone, label: status }
  return <Badge tone={entry.tone}>{entry.label}</Badge>
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger"
  size?: "sm" | "md"
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-[7px] font-medium transition-colors disabled:opacity-50 whitespace-nowrap",
        size === "sm" ? "px-2.5 py-1.5 text-[12px]" : "px-3.5 py-2 text-[13px]",
        variant === "primary" &&
          "bg-[var(--primary-solid)] text-white hover:bg-[var(--primary-solid-hover)] border border-[#3a66e3]",
        variant === "secondary" &&
          "bg-[var(--muted)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[#27364e]",
        variant === "ghost" &&
          "bg-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]",
        variant === "danger" &&
          "bg-[var(--red-bg)] text-[var(--red-text)] border border-[#6e3545] hover:bg-[#592f3b]",
        className,
      )}
    />
  )
}

export function Card({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={clsx(
        "rounded-[10px] border border-[var(--border)] bg-[var(--card)]",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
      <div>
        <h2 className="text-[13.5px] font-semibold text-[var(--foreground)]">{title}</h2>
        {subtitle && (
          <p className="mt-0.5 text-[12px] text-[var(--muted-foreground)]">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  )
}

export function StatTile({
  label,
  value,
  meta,
  tone = "default",
}: {
  label: string
  value: string | number
  meta?: string
  tone?: "default" | "green" | "amber" | "red" | "blue"
}) {
  const accentMap = {
    default: "text-[var(--foreground)]",
    green: "text-[var(--green-text)]",
    amber: "text-[var(--amber-text)]",
    red: "text-[var(--red-text)]",
    blue: "text-[var(--blue-text)]",
  }
  return (
    <Card className="p-3.5">
      <div className="text-[11.5px] font-medium text-[var(--muted-foreground)]">{label}</div>
      <div className={clsx("mt-1.5 text-[22px] font-semibold leading-none tabular-nums", accentMap[tone])}>
        {value}
      </div>
      {meta && (
        <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">{meta}</div>
      )}
    </Card>
  )
}

export function EmptyState({
  icon,
  title,
  detail,
  action,
}: {
  icon?: ReactNode
  title: string
  detail: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 grid h-10 w-10 place-items-center rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)]">
          {icon}
        </div>
      )}
      <p className="text-[13.5px] font-semibold text-[var(--foreground)]">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] text-[var(--muted-foreground)]">{detail}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={onClose}
    >
      <div
        className={clsx(
          "flex max-h-[90dvh] w-full flex-col rounded-[12px] border border-[var(--border)] bg-[var(--popover)] shadow-2xl",
          wide ? "max-w-3xl" : "max-w-xl",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-3.5">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[var(--foreground)]">{title}</h3>
            {subtitle && (
              <p className="mt-0.5 text-[12px] text-[var(--muted-foreground)]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
