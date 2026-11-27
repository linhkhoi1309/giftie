import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { Avatar, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { ApiFailure } from '../lib/api'
import { formatShortDate, parseDate } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { occasionIcon, planGiftLink, upcoming, useMe, useRecipient } from '../lib/queries'
import { useDaysLeftLabel } from '../lib/useDaysLeftLabel'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">{children}</div>
    </section>
  )
}

// "Sinh nhật Mẹ" → "sinh nhật Mẹ", so it reads naturally inside a sentence
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

// Person detail (DESIGN.md §4.7): profile, what Giftie remembers, occasions, gift history, Plan gift.
export default function PersonDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const me = useMe()
  const person = useRecipient(id)
  const daysLeft = useDaysLeftLabel()

  if (person.isPending || me.isPending)
    return (
      <>
        <PageHeader title="" />
        <SkeletonList rows={3} />
      </>
    )
  if (person.isError || me.isError) {
    const notFound = person.error instanceof ApiFailure && person.error.status === 404
    return (
      <>
        <PageHeader title={t('people.title')} />
        {notFound ? (
          <p className="p-8 text-center text-muted">{t('people.notFound')}</p>
        ) : (
          <ErrorState onRetry={() => void Promise.all([person.refetch(), me.refetch()])} />
        )}
      </>
    )
  }

  const r = person.data
  const occasions = upcoming(r.occasions, me.data.today)
  const next = occasions[0]
  const relationship = t(`people.rel.${r.relationship}`, { defaultValue: r.relationship })
  const planMessage = next
    ? t('people.planMessageOccasion', { occasion: lowerFirst(next.title) })
    : t('people.planMessage', { name: r.name })

  return (
    <>
      <PageHeader title={r.name} />
      <div className="flex flex-col gap-5 p-4">
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <Avatar name={r.name} size={72} />
          <div>
            <h1 className="text-xl font-bold">{r.name}</h1>
            <p className="text-sm text-muted">
              {relationship} · {t('people.callThem', { term: r.kinshipTerm })}
            </p>
          </div>
          {next && (
            <p className="rounded-full bg-brand-soft px-3 py-1 text-sm font-medium text-brand">
              {occasionIcon[next.type]} {next.title} · {daysLeft(next.daysLeft)}
            </p>
          )}
          <Link
            to={planGiftLink(r, next, planMessage)}
            className="mt-1 flex h-12 w-full items-center justify-center rounded-full bg-brand font-semibold text-white shadow-raised"
          >
            🎁 {t('people.planGift')}
          </Link>
        </div>

        <Section title={t('people.profile')}>
          <dl className="flex flex-col gap-2 text-sm">
            {r.birthday && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted">{t('people.birthday')}</dt>
                <dd>{`${parseDate(r.birthday).getDate()}/${parseDate(r.birthday).getMonth() + 1}`}</dd>
              </div>
            )}
            {r.address && (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted">{t('people.address')}</dt>
                <dd className="text-right">{r.address}</dd>
              </div>
            )}
          </dl>
          {r.interests.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.interests.map((i) => (
                <span key={i} className="rounded-full bg-canvas px-2.5 py-1 text-xs">
                  {i}
                </span>
              ))}
            </div>
          )}
        </Section>

        <Section title={t('people.memories')}>
          {r.memories.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noMemories')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {r.memories.map((m) => (
                <li key={m.id} className="text-sm">
                  <p>{m.text}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {m.source === 'agent' ? (
                      <span className="font-medium text-brand">✨ {t('people.learnedFromChat')}</span>
                    ) : (
                      t('people.addedByYou')
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('people.occasions')}>
          {occasions.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noOccasions')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {occasions.map((o) => (
                <li key={o.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="text-xl" aria-hidden>
                    {occasionIcon[o.type]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{o.title}</p>
                    <p className="text-xs text-muted">
                      {formatShortDate(o.nextDate, i18n.language, true)} · {daysLeft(o.daysLeft)}
                    </p>
                  </div>
                  <Link
                    to={planGiftLink(r, o, t('people.planMessageOccasion', { occasion: lowerFirst(o.title) }))}
                    className="shrink-0 rounded-full border border-brand/30 px-3 py-1.5 text-xs font-semibold text-brand"
                  >
                    {t('people.plan')}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('people.history')}>
          {r.orders.length === 0 ? (
            <p className="text-sm text-muted">{t('people.noHistory')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {r.orders.map((o) => (
                <li key={o.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <Link to={`/orders/${o.id}`} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{o.items.map((i) => i.name).join(', ')}</p>
                      <p className="text-xs text-muted">
                        {new Date(o.createdAt).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN')}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums">{formatVnd(o.total)}</p>
                      <p className="text-xs text-success">{t(`orders.status.${o.status}`)}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  )
}
