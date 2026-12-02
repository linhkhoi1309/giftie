import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { BackendStatus } from '../components/shell/BackendStatus'
import { Avatar, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { LimitSheet, type LimitField } from '../components/sheets/LimitSheet'
import { PinSetup } from '../components/sheets/PinSetup'
import { Sheet } from '../components/sheets/Sheet'
import { features } from '../features'
import { setLanguage } from '../i18n'
import { api } from '../lib/api'
import { authEnabled, signOutUser, useAuth } from '../lib/auth'
import { parseDate } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { useEmployees, useMe } from '../lib/queries'

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="flex flex-col divide-y divide-line rounded-[var(--radius-card)] bg-surface px-4 shadow-card">
        {children}
      </div>
    </section>
  )
}

// Settings (DESIGN.md §4.11): account, limits (P0), language, demo tools (P1: time machine, reset demo data).
// Over-cap warnings link here as /settings#limits.
export default function SettingsPage() {
  const { t, i18n } = useTranslation()
  const auth = useAuth()
  const me = useMe()
  const employees = useEmployees(features.teamDashboard)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [limit, setLimit] = useState<LimitField | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pinSheet, setPinSheet] = useState(false)

  useEffect(() => {
    if (location.hash && me.data) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [location.hash, me.data])

  // Everything depends on "today" and on the demo data, so refetch it all
  const time = useMutation({
    mutationFn: (action: 'jump_next_occasion' | 'plus_day' | 'reset') => api('POST /demo/time', { body: { action } }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(['me'], fresh)
      void queryClient.invalidateQueries()
    },
  })
  const reset = useMutation({
    mutationFn: () => api('POST /demo/reset'),
    // A full reload also clears in-memory state (mock data, chat), so the demo starts truly fresh
    onSuccess: () => window.location.assign('/'),
  })

  async function logOut() {
    await signOutUser()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  function changeLanguage(lang: 'vi' | 'en') {
    setLanguage(lang)
    void api('PATCH /me', { body: { language: lang } }).catch(() => {}) // remembered server-side for the agent's replies
  }

  const header = <PageHeader title={t('shell.settings')} />
  if (me.isPending)
    return (
      <>
        {header}
        <SkeletonList rows={4} />
      </>
    )
  if (me.isError)
    return (
      <>
        {header}
        <ErrorState onRetry={() => void me.refetch()} />
      </>
    )

  const m = me.data
  const lang = i18n.language === 'en' ? 'en-GB' : 'vi-VN'
  const demoDate = parseDate(m.today).toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  })

  const limitRow = (field: LimitField, extra?: ReactNode) => (
    <button
      key={field}
      type="button"
      onClick={() => setLimit(field)}
      className="flex items-center justify-between gap-3 py-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{t(`settings.limit.${field}`)}</span>
        {extra}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-sm">
        <span className="font-semibold tabular-nums">{formatVnd(m[field])}</span>
        <span className="text-muted" aria-hidden>
          ›
        </span>
      </span>
    </button>
  )

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 p-4">
        {auth.status === 'signedIn' && (
          <Section title={t('settings.account')}>
            <div className="flex items-center gap-3 py-3">
              <Avatar name={m.name} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{m.name}</span>
                <span className="block truncate text-xs text-muted">
                  {auth.username.includes('@') ? auth.username : `@${auth.username}`}
                </span>
              </span>
              {authEnabled && (
                <button
                  type="button"
                  onClick={() => void logOut()}
                  className="tap shrink-0 text-sm font-semibold text-danger"
                >
                  {t('settings.signOut')}
                </button>
              )}
            </div>
            <AddressRow address={m.address} />
            {authEnabled && (
              <button
                type="button"
                onClick={() => setPinSheet(true)}
                className="flex items-center justify-between border-t border-line py-3 text-left text-sm"
              >
                <span>🔑 {m.pinSet === false ? t('pin.createAction') : t('pin.changeAction')}</span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </button>
            )}
          </Section>
        )}
        <Sheet
          open={pinSheet}
          onClose={() => setPinSheet(false)}
          title={m.pinSet === false ? t('pin.createAction') : t('pin.changeAction')}
        >
          {pinSheet && <PinSetup change={m.pinSet !== false} onDone={() => setPinSheet(false)} />}
        </Sheet>

        <Section id="limits" title={t('settings.limits')}>
          {limitRow('txnCap')}
          {limitRow(
            'monthlyCap',
            <span className="block text-xs text-muted">
              {t('settings.spentThisMonth', { amount: formatVnd(m.monthSpent) })}
            </span>,
          )}
          {limitRow('monthlyGiftBudget')}
          <p className="py-2.5 text-xs text-muted">🔐 {t('settings.limitsNote')}</p>
        </Section>

        {m.partner && (
          <Section title={t('partner.title')}>
            <button
              type="button"
              onClick={() => navigate('/partner')}
              className="flex items-center justify-between gap-3 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">🏪 {m.partner.name}</span>
                <span className="block text-xs text-muted">{t('partner.settingsRowHelp')}</span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </button>
          </Section>
        )}

        {m.isAdmin && (
          <Section title={t('admin.title')}>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="flex items-center justify-between gap-3 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">🛠️ {t('admin.settingsRow')}</span>
                <span className="block text-xs text-muted">{t('admin.settingsRowHelp')}</span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </button>
          </Section>
        )}

        {features.teamDashboard && !!employees.data?.length && (
          <Section title={t('team.title')}>
            <button
              type="button"
              onClick={() => navigate('/team')}
              className="flex items-center justify-between gap-3 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">🏢 {t('team.settingsRow')}</span>
                <span className="block text-xs text-muted">{t('team.settingsRowHelp')}</span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </button>
          </Section>
        )}

        {features.privacyScreen && (
          <Section title={t('privacy.title')}>
            <button
              type="button"
              onClick={() => navigate('/settings/privacy')}
              className="flex items-center justify-between gap-3 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium">🔒 {t('privacy.settingsRow')}</span>
                <span className="block text-xs text-muted">{t('privacy.settingsRowHelp')}</span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </button>
          </Section>
        )}

        <Section title={t('settings.language')}>
          <div className="flex items-center justify-between py-3">
            <span className="text-sm">{t('settings.languageHelp')}</span>
            <div className="flex gap-1 rounded-full bg-brand-soft p-1 text-sm">
              {(['vi', 'en'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={i18n.language === l}
                  onClick={() => changeLanguage(l)}
                  className={`tap rounded-full px-3 whitespace-nowrap ${i18n.language === l ? 'bg-brand text-white' : 'text-brand'}`}
                >
                  {l === 'vi' ? 'Tiếng Việt' : 'English'}
                </button>
              ))}
            </div>
          </div>
        </Section>

        {features.demoTools && (
          <Section title={t('settings.demoTools')}>
            <div className="flex flex-col gap-3 py-3">
              <div>
                <p className="text-sm font-medium">⏩ {t('settings.timeMachine')}</p>
                <p className="text-xs text-muted">
                  {t('settings.demoToday', { date: demoDate })}
                  {m.timeOffsetDays !== 0 && (
                    <span className="font-semibold text-brand">
                      {' '}
                      ({t('settings.offset', { count: m.timeOffsetDays })})
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <DemoButton onClick={() => time.mutate('jump_next_occasion')} disabled={time.isPending}>
                  {t('settings.jumpNext')}
                </DemoButton>
                <DemoButton onClick={() => time.mutate('plus_day')} disabled={time.isPending}>
                  {t('settings.plusDay')}
                </DemoButton>
                {m.timeOffsetDays !== 0 && (
                  <DemoButton onClick={() => time.mutate('reset')} disabled={time.isPending}>
                    ↺ {t('settings.backToToday')}
                  </DemoButton>
                )}
              </div>
              <p className="text-xs text-muted">{t('settings.timeMachineHelp')}</p>
            </div>
            <div className="flex flex-col gap-2 py-3">
              <p className="text-sm font-medium">🔄 {t('settings.resetData')}</p>
              <p className="text-xs text-muted">{t('settings.resetHelp')}</p>
              {confirmReset ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => reset.mutate()}
                    disabled={reset.isPending}
                    className="min-h-10 flex-1 rounded-full bg-danger px-3 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {reset.isPending ? t('settings.resetting') : t('settings.resetConfirm')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="min-h-10 rounded-full border border-line px-4 text-sm font-semibold"
                  >
                    {t('settings.cancel')}
                  </button>
                </div>
              ) : (
                <DemoButton onClick={() => setConfirmReset(true)}>{t('settings.resetData')}</DemoButton>
              )}
              {(time.isError || reset.isError) && (
                <p role="alert" className="text-sm text-danger">
                  {t('agent.errorGeneric')}
                </p>
              )}
            </div>
          </Section>
        )}

        {features.onboarding && (
          <button
            type="button"
            onClick={() => navigate('/welcome?next=/settings')}
            className="tap self-center text-sm font-semibold text-brand"
          >
            {t('settings.replayIntro')}
          </button>
        )}
        <BackendStatus />
      </div>
      <LimitSheet field={limit} onClose={() => setLimit(null)} me={m} />
    </>
  )
}

function DemoButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="min-h-10 rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand disabled:opacity-50"
    >
      {children}
    </button>
  )
}

// Where "Giao cho tôi" parcels go (REFINEMENT.md). Giftie also saves it when you give it in chat.
function AddressRow({ address }: { address?: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(address ?? '')
  const save = useMutation({
    mutationFn: () => api('PATCH /me', { body: { address: value.trim() } }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(['me'], fresh)
      setEditing(false)
    },
  })
  if (!editing)
    return (
      <div className="flex items-center justify-between gap-3 border-t border-line py-3 text-sm">
        <span className="min-w-0">
          <span className="block">🏠 {t('settings.address')}</span>
          <span className="block truncate text-xs text-muted">{address || t('settings.addressNone')}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setValue(address ?? '')
            setEditing(true)
          }}
          className="tap shrink-0 font-semibold text-brand"
        >
          {address ? t('people.edit') : `+ ${t('settings.addressAdd')}`}
        </button>
      </div>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!save.isPending) save.mutate()
      }}
      className="flex flex-col gap-2 border-t border-line py-3 text-sm"
    >
      <label className="flex flex-col gap-1">
        <span className="text-muted">{t('settings.address')}</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          maxLength={200}
          placeholder={t('settings.addressPlaceholder')}
          className="h-10 rounded-xl border border-line bg-surface px-3 text-base"
        />
      </label>
      {save.isError && <p className="text-xs text-danger">{t('people.saveError')}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => setEditing(false)} className="text-muted">
          {t('settings.cancel')}
        </button>
        <button type="submit" disabled={save.isPending} className="font-semibold text-brand disabled:opacity-60">
          {t('people.save')}
        </button>
      </div>
    </form>
  )
}
