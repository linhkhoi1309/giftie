import { useTranslation } from 'react-i18next'
import { Placeholder } from '../components/shell/Placeholder'
import { PageHeader } from '../components/shell/TopBar'
import { setLanguage } from '../i18n'

// Routes whose real screens come in later tasks. Each one is replaced in place by its task.

export function CalendarPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('tabs.calendar')} task="K4.1" />
}

export function GroupsPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('tabs.groups')} task="K3.5" />
}

export function WalletPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('tabs.wallet')} task="K3.2" />
}

export function AgentPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('app.name')} />
      <Placeholder title={t('tabs.agent')} task="K1.4" />
    </>
  )
}

export function InboxPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('shell.inbox')} />
      <Placeholder title={t('shell.inbox')} task="K4.2" />
    </>
  )
}

export function SettingsPage() {
  const { t, i18n } = useTranslation()
  return (
    <>
      <PageHeader title={t('shell.settings')} />
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-card">
          <span>{t('settings.language')}</span>
          <div className="flex gap-1 rounded-full bg-brand-soft p-1 text-sm">
            {(['vi', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`rounded-full px-3 py-1 ${i18n.language === lang ? 'bg-brand text-white' : 'text-brand'}`}
              >
                {lang === 'vi' ? 'Tiếng Việt' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <Placeholder title={t('settings.more')} task="K4.5" />
      </div>
    </>
  )
}

export function NotFoundPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('shell.notFound')} task="—" />
}

export function LoginPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('login.title')} task="K1.3" />
}

export function PublicCardPage() {
  const { t } = useTranslation()
  return <Placeholder title={t('public.card')} task="K2.5" />
}

export function GroupContributePage() {
  const { t } = useTranslation()
  return <Placeholder title={t('public.contribute')} task="K3.6" />
}
