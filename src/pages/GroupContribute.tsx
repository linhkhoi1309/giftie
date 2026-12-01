import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { Confetti } from '../components/groups/Confetti'
import { FundProgress } from '../components/groups/FundProgress'
import { features } from '../features'
import { ApiFailure, api } from '../lib/api'
import { formatVnd, formatVndShort } from '../lib/format'
import { useCelebrate } from '../lib/useCelebrate'

// Public contribute page (DESIGN.md §4.8), no login: a teammate opens the shared link, sees the progress, enters a
// name and amount (prefilled with the suggested share) and pays with the demo wallet. Works in incognito.
export default function GroupContributePage() {
  const { slug = '' } = useParams()
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const key = ['public-fund', slug]
  const query = useQuery({
    queryKey: key,
    queryFn: () => api('GET /public/funds/:slug', { params: { slug } }),
    // Live while collecting, so the bar moves when others pay
    refetchInterval: (q) => (q.state.data?.fund.status === 'collecting' ? 3000 : false),
  })
  const [name, setName] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [wish, setWish] = useState('')
  const [paidAmount, setPaidAmount] = useState<number | null>(null)
  const [wishSent, setWishSent] = useState(false)
  const data = query.data
  const celebrate = useCelebrate(data ? data.fund.collected >= data.fund.targetAmount : undefined)

  useEffect(() => {
    if (data) document.title = t('contribute.pageTitle', { title: data.fund.title })
  }, [data, t])

  const contribute = useMutation({
    mutationFn: (body: { name: string; amount: number; wish?: string }) =>
      api('POST /public/funds/:slug/contribute', { params: { slug }, body }),
    onSuccess: (fresh, body) => {
      queryClient.setQueryData(key, fresh)
      setPaidAmount(body.amount)
      setWishSent(!!body.wish)
    },
  })

  if (query.isPending)
    return (
      <div className="flex flex-1 flex-col gap-4 bg-canvas p-5">
        <div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-surface" />
        <div className="h-56 animate-pulse rounded-[var(--radius-card)] bg-surface" />
      </div>
    )

  if (query.isError || !data) {
    const notFound = query.error instanceof ApiFailure && query.error.status === 404
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas p-8 text-center">
        <p className="text-5xl" aria-hidden>
          👥
        </p>
        <h1 className="text-xl font-bold">{notFound ? t('contribute.notFound') : t('states.errorTitle')}</h1>
        <p className="text-muted">{notFound ? t('contribute.notFoundBody') : t('states.errorBody')}</p>
        {!notFound && (
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-2 h-11 rounded-full bg-brand px-5 font-semibold text-white"
          >
            {t('agent.retry')}
          </button>
        )}
      </div>
    )
  }

  const { fund, recipientName, contributions, suggestedAmount } = data
  const value = amount ?? suggestedAmount
  const open = fund.status === 'collecting' || fund.status === 'extended'
  const paidPeople = contributions.filter((c) => c.status === 'paid')
  const errorCode = contribute.error instanceof ApiFailure ? contribute.error.body.error : contribute.error ? 'unknown' : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || value < 10_000 || contribute.isPending) return
    contribute.mutate({ name: name.trim(), amount: value, wish: wish.trim() || undefined })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 bg-gradient-to-b from-brand-soft to-canvas px-5 py-8">
      {celebrate && <Confetti />}
      <header className="text-center">
        <p className="text-sm text-muted">{t('contribute.invite', { name: fund.organizerName })}</p>
        <h1 className="mt-1 text-2xl font-bold">{fund.title}</h1>
        {recipientName && <p className="mt-1 text-muted">🎁 {t('contribute.for', { name: recipientName })}</p>}
      </header>

      <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
        <FundProgress
          collected={fund.collected}
          target={fund.targetAmount}
          paid={paidPeople.length}
          members={data.openJoin ? undefined : contributions.length}
          size="lg"
        />
        {data.openJoin && <p className="text-sm text-muted">🔗 {t('contribute.openJoin', { count: paidPeople.length })}</p>}
        <div className="flex flex-wrap gap-1.5">
          {/* Not paid yet: tap your own name to fill the form */}
          {contributions.map((c, i) =>
            c.status === 'paid' ? (
              <span key={i} className="rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
                ✓ {c.name}
              </span>
            ) : (
              <button
                key={i}
                type="button"
                onClick={() => setName(c.name)}
                aria-pressed={name === c.name}
                className={`rounded-full px-2.5 py-1 text-xs ${
                  name === c.name ? 'bg-brand text-white' : 'bg-canvas text-muted hover:bg-brand-soft'
                }`}
              >
                ◌ {c.name}
              </button>
            ),
          )}
        </div>
      </section>

      {paidAmount !== null ? (
        <section className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] bg-success-soft p-5 text-center">
          <p className="text-4xl" aria-hidden>
            🎉
          </p>
          <p className="text-lg font-bold text-success">{t('contribute.thanks', { amount: formatVnd(paidAmount) })}</p>
          <p className="text-sm">{t('contribute.thanksBody', { name: fund.organizerName })}</p>
          {wishSent && <p className="text-sm font-medium">💌 {t('contribute.wishAdded', { name: recipientName })}</p>}
        </section>
      ) : !open ? (
        <p className="rounded-[var(--radius-card)] bg-surface p-4 text-center text-sm shadow-card">
          {t(`contribute.closed.${fund.status}`, { defaultValue: t('contribute.closed.default') })}
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('contribute.name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={40}
              autoComplete="name"
              placeholder={t('contribute.namePlaceholder')}
              className="h-11 rounded-xl border border-line px-3 text-base font-normal"
            />
          </label>
          <div className="flex flex-col gap-2 text-sm font-medium">
            {t('contribute.amount')}
            <div className="flex flex-wrap gap-2">
              {[suggestedAmount, suggestedAmount + 50_000, suggestedAmount * 2].map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAmount(a)}
                  aria-pressed={value === a}
                  className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${
                    value === a ? 'border-brand bg-brand text-white' : 'border-line'
                  }`}
                >
                  {formatVndShort(a)}
                </button>
              ))}
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={10_000}
              step={1_000}
              value={value}
              onChange={(e) => setAmount(Number(e.target.value))}
              aria-label={t('contribute.amount')}
              className="h-11 rounded-xl border border-line px-3 text-base font-normal tabular-nums"
            />
          </div>
          {features.combinedGroupCard && (
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('contribute.wish')}
              <input
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                maxLength={120}
                placeholder={t('contribute.wishPlaceholder', { name: recipientName })}
                className="h-11 rounded-xl border border-line px-3 text-base font-normal"
              />
            </label>
          )}
          {errorCode && (
            <p role="alert" className="text-sm text-danger">
              {t(`contribute.error.${errorCode}`, { defaultValue: t('contribute.error.unknown') })}
            </p>
          )}
          <button
            type="submit"
            disabled={!name.trim() || value < 10_000 || contribute.isPending}
            className="h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
          >
            {contribute.isPending ? t('confirm.paying') : t('contribute.pay', { amount: formatVnd(value) })}
          </button>
          <p className="text-center text-xs text-muted">{t('contribute.demoNote')}</p>
        </form>
      )}

      <Link to="/" className="mt-auto text-center text-sm text-muted underline">
        🎁 {t('contribute.madeWith')}
      </Link>
    </div>
  )
}
