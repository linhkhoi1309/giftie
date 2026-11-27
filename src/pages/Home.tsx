import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { SparklesIcon } from '../components/shell/icons'
import { API_URL, getHealth } from '../lib/api'
import { useMe } from '../lib/queries'

function BackendStatus() {
  const { t } = useTranslation()
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth, enabled: !!API_URL, retry: 1 })
  const label = !API_URL
    ? t('setup.backendMocks')
    : health.isPending
      ? t('setup.backendChecking')
      : health.data?.ok
        ? t('setup.backendOk')
        : t('setup.backendDown')
  return <p className="text-center text-xs text-muted">{label}</p>
}

// Home (DESIGN.md §4.2). Upcoming strip, budget widget, quick actions and recent orders arrive in K4.3.
export default function Home() {
  const { t } = useTranslation()
  const me = useMe()
  return (
    <div className="flex flex-col gap-4 p-4">
      {me.isPending ? (
        <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      ) : (
        <h1 className="text-2xl font-bold">{t('home.greeting', { name: me.data?.name ?? t('home.you') })}</h1>
      )}
      <Link
        to="/agent"
        className="flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3.5 text-muted shadow-card"
      >
        <SparklesIcon size={20} className="text-brand" />
        {t('home.ask')}
      </Link>
      <Link
        to="/people"
        className="flex items-center justify-between rounded-[var(--radius-card)] bg-surface px-4 py-3.5 font-medium shadow-card"
      >
        <span>👥 {t('home.people')}</span>
        <span className="text-muted" aria-hidden>
          ›
        </span>
      </Link>
      <BackendStatus />
    </div>
  )
}
