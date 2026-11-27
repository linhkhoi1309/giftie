import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

// Screen states from DESIGN.md §6: loading skeletons, a plain error with Retry, a friendly empty state.

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-[72px] animate-pulse rounded-[var(--radius-card)] bg-surface shadow-card" />
      ))}
    </div>
  )
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <p className="font-semibold">{t('states.errorTitle')}</p>
      <p className="text-sm text-muted">{t('states.errorBody')}</p>
      <button type="button" onClick={onRetry} className="h-11 rounded-full bg-brand px-5 font-semibold text-white">
        {t('agent.retry')}
      </button>
    </div>
  )
}

export function EmptyState({ icon, title, action }: { icon: string; title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="text-5xl" aria-hidden>
        {icon}
      </span>
      <p className="font-semibold">{title}</p>
      {action}
    </div>
  )
}

const avatarColors = ['bg-[#a50064]', 'bg-[#7b61ff]', 'bg-[#0f9d8a]', 'bg-[#e8710a]', 'bg-[#1565c0]', 'bg-[#c2185b]']

// Initial on a colour picked from the name, so each person keeps the same colour everywhere.
export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const hash = [...name].reduce((h, c) => h + c.charCodeAt(0), 0)
  const initial = name.replace(/^(Chị|Anh|Cô|Chú|Bác|Bé|Em)\s+/i, '').slice(0, 1).toUpperCase()
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${avatarColors[hash % avatarColors.length]}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {initial}
    </span>
  )
}
