import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'

// Building blocks of the desktop web pages (the admin dashboard and the shop partner portal): a sticky header
// with tabs, cards, bars, table cells and form fields. The phone app keeps its own components.

export function WebHeader({
  title,
  subtitle,
  actions,
  tabs,
  tab,
  onTab,
  backTo = '/settings',
  backLabel,
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  tabs?: { id: string; label: string; badge?: number }[]
  tab?: string
  onTab?: (id: string) => void
  backTo?: string
  backLabel: string
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-3">
        <span className="text-2xl" aria-hidden>
          🎁
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold">{title}</h1>
          {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
        </div>
        {actions}
        <Link to={backTo} className="shrink-0 rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-white">
          {backLabel}
        </Link>
      </div>
      {tabs && (
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => onTab?.(t.id)}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm font-semibold ${
                tab === t.id ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
              {!!t.badge && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-[11px] text-white">{t.badge}</span>}
            </button>
          ))}
        </nav>
      )}
    </header>
  )
}

export const WebBody = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6">{children}</div>
)

export function Card({ title, children, className = '', actions }: { title?: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl bg-surface p-5 shadow-card ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex items-center gap-3">
          {title && <h2 className="flex-1 text-sm font-semibold text-muted uppercase">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
    </div>
  )
}

// One labelled bar per key, as a share of the largest
export function Bars({ counts, label }: { counts: Record<string, number>; label: (key: string) => string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...rows.map(([, n]) => n))
  if (!rows.length) return <p className="text-sm text-muted">—</p>
  return (
    <ul className="flex flex-col gap-2">
      {rows.map(([key, n]) => (
        <li key={key} className="grid grid-cols-[minmax(7rem,10rem)_1fr_2.5rem] items-center gap-3 text-sm">
          <span className="truncate text-muted">{label(key)}</span>
          <span className="h-2.5 rounded-full bg-brand/80" style={{ width: `${Math.max(4, (n / max) * 100)}%` }} />
          <span className="text-right font-medium tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  )
}

export const th = 'px-3 py-2 text-left text-xs font-medium text-muted'
export const td = 'px-3 py-2.5 align-middle'

export function Table({ head, children, minWidth = '40rem' }: { head: ReactNode; children: ReactNode; minWidth?: string }) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead className="border-b border-line">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  )
}

export const inputClass = 'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm'

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-sm ${className}`}>
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  )
}

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} className={`${inputClass} ${props.className ?? ''}`} />

export const Select = ({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) => (
  <select {...props} className={`${inputClass} ${props.className ?? ''}`}>
    {children}
  </select>
)

type Tone = 'brand' | 'plain' | 'danger' | 'ghost'
const tones: Record<Tone, string> = {
  brand: 'bg-brand text-white',
  plain: 'border border-line bg-surface',
  danger: 'border border-danger/40 text-danger',
  ghost: 'text-brand',
}
export function Button({
  tone = 'plain',
  children,
  ...props
}: { tone?: Tone; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`rounded-full px-3.5 py-1.5 text-sm font-semibold disabled:opacity-50 ${tones[tone]} ${props.className ?? ''}`}
    >
      {children}
    </button>
  )
}

const statusTone: Record<string, string> = {
  active: 'bg-success-soft text-success',
  pending: 'bg-warning-soft text-warning',
  draft: 'bg-canvas text-muted',
  paused: 'bg-canvas text-muted',
  rejected: 'bg-danger-soft text-danger',
  expired: 'bg-canvas text-muted',
  invited: 'bg-warning-soft text-warning',
  suspended: 'bg-danger-soft text-danger',
}
export const Pill = ({ status, label }: { status: string; label: string }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${statusTone[status] ?? 'bg-canvas text-muted'}`}>
    {label}
  </span>
)
