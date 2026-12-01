import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PinSetup } from '../components/sheets/PinSetup'
import { useIsDemoAccount } from '../lib/auth'
import { api } from '../lib/api'
import { useMe } from '../lib/queries'
import demo from '../shared/demo-accounts.json'

const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')

// Onboarding carousel (DESIGN.md §4.1, P2): shown once after the first login, skippable.
// 1 what Giftie does · 2 you always approve · 3 this is a demo (and where the demo tools are). A new account then
// creates its payment PIN (REFINEMENT.md); skipping the slides doesn't skip that.
export default function WelcomePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [index, setIndex] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const me = useMe()
  const isDemo = useIsDemoAccount()
  const [pinStep, setPinStep] = useState(false)

  const done = useMutation({
    mutationFn: () => api('PATCH /me', { body: { onboarded: true } }),
    onSettled: (fresh) => {
      if (fresh) queryClient.setQueryData(['me'], fresh)
      navigate(next, { replace: true }) // never trap the user here, even if saving failed
    },
  })
  const finish = { isPending: done.isPending, mutate: () => (me.data?.pinSet === false ? setPinStep(true) : done.mutate()) }

  const slides: { icon: string; title: string; body: string; extra: ReactNode }[] = [
    {
      icon: '🎁',
      title: t('welcome.s1Title'),
      body: t('welcome.s1Body'),
      extra: (
        <div className="flex w-full flex-col gap-2 text-left text-sm">
          <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3 py-2 text-white">
            {t('welcome.s1User')}
          </p>
          <p className="max-w-[90%] rounded-2xl rounded-tl-md bg-surface px-3 py-2 shadow-card">
            {t('welcome.s1Agent')}
          </p>
        </div>
      ),
    },
    {
      icon: '🔐',
      title: t('welcome.s2Title'),
      body: t('welcome.s2Body'),
      extra: (
        <div className="flex gap-2" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-lg">
              •
            </span>
          ))}
        </div>
      ),
    },
    {
      icon: '🧪',
      title: t('welcome.s3Title'),
      body: t('welcome.s3Body'),
      extra: (
        <ul className="flex w-full flex-col gap-1.5 rounded-xl bg-surface p-3 text-left text-sm shadow-card">
          <li>⏩ {t('welcome.s3Time')}</li>
          <li>🔄 {t('welcome.s3Reset')}</li>
          {isDemo && <li>🔑 {t('welcome.s3Pin', { pin: demo.pin })}</li>}
        </ul>
      ),
    },
  ]
  const last = index === slides.length - 1

  if (pinStep)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 bg-gradient-to-b from-brand-soft to-canvas px-8 text-center">
        <span className="grid size-24 place-items-center rounded-full bg-surface text-5xl shadow-card" aria-hidden>
          🔑
        </span>
        <h1 className="text-2xl font-bold">{t('pin.createTitle')}</h1>
        <p className="text-muted">{t('pin.createBody')}</p>
        <PinSetup onDone={() => done.mutate()} />
      </div>
    )

  function goTo(i: number) {
    const el = track.current
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
    setIndex(i)
  }

  return (
    <div className="flex flex-1 flex-col bg-gradient-to-b from-brand-soft to-canvas">
      <div className="flex min-h-[60px] justify-end p-3">
        {!last && (
          <button
            type="button"
            onClick={() => finish.mutate()}
            className="rounded-full px-3 py-1.5 text-sm font-semibold text-muted hover:bg-surface"
          >
            {t('welcome.skip')}
          </button>
        )}
      </div>

      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget
          const i = Math.round(el.scrollLeft / el.clientWidth)
          if (i !== index) setIndex(i)
        }}
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
        aria-roledescription="carousel"
      >
        {slides.map((s, i) => (
          <section
            key={s.icon}
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${slides.length}`}
            aria-hidden={i !== index}
            className="flex w-full shrink-0 snap-center flex-col items-center justify-center gap-5 px-8 text-center"
          >
            <span className="grid size-24 place-items-center rounded-full bg-surface text-5xl shadow-card" aria-hidden>
              {s.icon}
            </span>
            <h1 className="text-2xl font-bold">{s.title}</h1>
            <p className="text-muted">{s.body}</p>
            {s.extra}
          </section>
        ))}
      </div>

      <div className="flex flex-col items-center gap-5 px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2" role="tablist" aria-label={t('welcome.steps')}>
          {slides.map((s, i) => (
            <button
              key={s.icon}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`${i + 1}`}
              onClick={() => goTo(i)}
              className={`h-2 rounded-full transition-all ${i === index ? 'w-6 bg-brand' : 'w-2 bg-brand/25'}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => (last ? finish.mutate() : goTo(index + 1))}
          disabled={finish.isPending}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-60"
        >
          {last ? t('welcome.start') : t('welcome.next')}
        </button>
      </div>
    </div>
  )
}
