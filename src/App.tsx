import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Route, Routes } from 'react-router-dom'
import { setLanguage } from './i18n'
import { API_URL, getHealth } from './lib/api'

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
  return <p className="text-xs text-muted">{label}</p>
}

// Placeholder: the real app shell (TopBar, BottomTabs, pages) is task K1.1 in PLAN.md.
function SetupCheck() {
  const { t, i18n } = useTranslation()
  return (
    <main className="mx-auto flex min-h-full max-w-[430px] flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="rounded-[var(--radius-card)] bg-brand-soft px-6 py-8">
        <h1 className="text-2xl font-bold text-brand">{t('app.name')}</h1>
        <p className="mt-1 text-muted">{t('app.tagline')}</p>
        <p className="mt-4 text-sm">{t('setup.ready')}</p>
      </div>
      <BackendStatus />
      <button
        className="rounded-full border border-line px-4 py-2 text-sm"
        onClick={() => setLanguage(i18n.language === 'vi' ? 'en' : 'vi')}
      >
        {i18n.language === 'vi' ? 'English' : 'Tiếng Việt'}
      </button>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="*" element={<SetupCheck />} />
    </Routes>
  )
}
