import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { BellIcon, ChevronLeftIcon } from './icons'

interface TopBarProps {
  userName?: string
  unread?: number
}

// Tab screens: logo, Inbox bell with unread badge, avatar → Settings (DESIGN.md §3).
export function TopBar({ userName, unread = 0 }: TopBarProps) {
  const { t } = useTranslation()
  return (
    <header className="flex h-topbar items-center justify-between bg-surface px-4">
      <Link to="/" className="text-xl font-bold tracking-tight text-brand">
        {t('app.name')}
      </Link>
      <div className="flex items-center gap-2">
        <Link
          to="/inbox"
          aria-label={unread ? t('shell.inboxUnread', { count: unread }) : t('shell.inbox')}
          className="relative grid size-11 place-items-center rounded-full text-ink hover:bg-brand-soft"
        >
          <BellIcon />
          {unread > 0 && (
            <span className="absolute top-1.5 right-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Link>
        <Link
          to="/settings"
          aria-label={t('shell.settings')}
          className="grid size-9 place-items-center rounded-full bg-brand text-sm font-semibold text-white"
        >
          {(userName ?? '?').slice(0, 1).toUpperCase()}
        </Link>
      </div>
    </header>
  )
}

// Full-screen pages pushed on top of the tabs: back arrow + title (+ optional action on the right).
export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <header className="sticky top-0 z-10 flex h-topbar shrink-0 items-center gap-1 bg-surface px-2">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
        aria-label={t('shell.back')}
        className="grid size-11 place-items-center rounded-full hover:bg-brand-soft"
      >
        <ChevronLeftIcon />
      </button>
      <h1 className="flex-1 truncate text-lg font-semibold">{title}</h1>
      {action}
    </header>
  )
}
