const styles = {
  info: { box: 'bg-brand-soft border-brand/20', title: 'text-brand', icon: 'ℹ️' },
  warn: { box: 'bg-warning-soft border-warning/30', title: 'text-warning', icon: '⚠️' },
  block: { box: 'bg-danger-soft border-danger/30', title: 'text-danger', icon: '⛔' },
} as const

// Over cap / suspicious / missing info (DESIGN.md §4.3). "block" means the action cannot go ahead.
export function WarningCard({ level, title, detail }: { level: keyof typeof styles; title: string; detail: string }) {
  const s = styles[level]
  return (
    <section role={level === 'block' ? 'alert' : 'status'} className={`flex gap-3 rounded-[var(--radius-card)] border p-4 ${s.box}`}>
      <span aria-hidden className="text-lg leading-6">
        {s.icon}
      </span>
      <div>
        <p className={`font-semibold ${s.title}`}>{title}</p>
        <p className="mt-0.5 text-sm text-ink/80">{detail}</p>
      </div>
    </section>
  )
}
