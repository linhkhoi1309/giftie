import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ApproveFundSheet } from '../components/groups/ApproveFundSheet'
import { Confetti } from '../components/groups/Confetti'
import { FundProgress } from '../components/groups/FundProgress'
import { FundStatusChip } from '../components/groups/FundStatusChip'
import { GroupCardSection } from '../components/groups/GroupCardSection'
import { ShareFundSheet } from '../components/groups/ShareFundSheet'
import { Avatar, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { features } from '../features'
import { ApiFailure, api } from '../lib/api'
import { formatRelative, formatVnd } from '../lib/format'
import { agentLink } from '../lib/links'
import { useFund } from '../lib/queries'
import { useCelebrate } from '../lib/useCelebrate'
import { useNow } from '../lib/useNow'
import type { DeadlineAction, FundDetail, GroupFeedItem } from '../shared/contracts'

const feedIcon: Record<GroupFeedItem['kind'], string> = {
  created: '📝',
  paid: '💸',
  reminded: '🔔',
  reached: '🎯',
  ordered: '🎁',
  refunded: '↩️',
  deadline_missed: '⏰',
  extended: '📅',
  downgraded: '🔄',
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">{children}</div>
    </section>
  )
}

// Group fund detail (DESIGN.md §4.8, PLAN.md §4.5): live progress, share link + QR, remind unpaid, the demo tools
// (simulate teammates, expire now), missed-deadline choices, gift plan, contributors and the feed.
export default function GroupFundDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const fund = useFund(id)
  const now = useNow(15_000)
  const [shareOpen, setShareOpen] = useState(false)
  const [approveOpen, setApproveOpen] = useState(false)
  const d = fund.data
  const celebrate = useCelebrate(d ? d.fund.collected >= d.fund.targetAmount : undefined)

  // Every action returns the fresh FundDetail; put it straight into the cache
  const action = useMutation({
    mutationFn: (run: () => Promise<FundDetail>) => run(),
    onSuccess: (detail) => {
      queryClient.setQueryData(['funds', id], detail)
      void queryClient.invalidateQueries({ queryKey: ['funds'], exact: true })
    },
  })
  const params = { params: { id } }
  const remind = () => action.mutate(() => api('POST /funds/:id/remind', params))
  const simulate = () => action.mutate(() => api('POST /funds/:id/simulate', params))
  const expire = () => action.mutate(() => api('POST /funds/:id/expire', params))
  const decide = (a: DeadlineAction) =>
    action.mutate(() => api('POST /funds/:id/deadline-action', { ...params, body: { action: a } }))

  if (fund.isPending)
    return (
      <>
        <PageHeader title={t('groups.title')} />
        <SkeletonList rows={4} />
      </>
    )
  if (fund.isError || !d) {
    const notFound = fund.error instanceof ApiFailure && fund.error.status === 404
    return (
      <>
        <PageHeader title={t('groups.title')} />
        {notFound ? (
          <p className="p-8 text-center text-muted">{t('groups.notFound')}</p>
        ) : (
          <ErrorState onRetry={() => void fund.refetch()} />
        )}
      </>
    )
  }

  const f = d.fund
  const paid = d.contributions.filter((c) => c.status === 'paid')
  const unpaid = d.contributions.filter((c) => c.status === 'unpaid')
  const collecting = f.status === 'collecting' || f.status === 'extended'
  const approved = !!f.approvalAt
  const overdue = collecting && Date.parse(f.deadline) < now
  const deadlineText = new Date(f.deadline).toLocaleString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const errorCode = action.error instanceof ApiFailure ? action.error.body.error : action.error ? 'unknown' : null

  return (
    <>
      {celebrate && <Confetti />}
      <PageHeader
        title={t('groups.title')}
        action={
          <Link
            to={agentLink({ fund: { id: f.id, title: f.title } })}
            className="mr-1 flex h-9 shrink-0 items-center rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand hover:bg-brand-soft"
          >
            ✨ {t('groups.askGiftie')}
          </Link>
        }
      />
      <div className="flex flex-col gap-5 p-4">
        <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-lg font-bold">{f.title}</h1>
            <FundStatusChip status={f.status} overdue={overdue} />
          </div>
          <FundProgress
            collected={f.collected}
            target={f.targetAmount}
            paid={paid.length}
            members={f.openJoin ? undefined : d.contributions.length}
            size="lg"
          />
          {f.openJoin && <p className="text-sm text-muted">🔗 {t('groups.openJoin', { count: paid.length })}</p>}
          <p className="text-sm text-muted">
            ⏰ {t('groups.deadlineAt', { when: deadlineText })}
            {collecting && ` · ${formatRelative(f.deadline, i18n.language, now)}`}
          </p>

          {!approved ? (
            <button
              type="button"
              onClick={() => setApproveOpen(true)}
              className="h-11 rounded-full bg-brand font-semibold text-white shadow-raised"
            >
              🔐 {t('groups.approveCta')}
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="min-h-10 flex-1 rounded-full bg-brand px-3 text-sm font-semibold text-white"
              >
                🔗 {t('groups.shareAndQr')}
              </button>
              {collecting && unpaid.length > 0 && (
                <button
                  type="button"
                  onClick={remind}
                  disabled={action.isPending}
                  className="min-h-10 flex-1 rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand disabled:opacity-50"
                >
                  🔔 {t('groups.remind', { count: unpaid.length })}
                </button>
              )}
            </div>
          )}

          {features.demoTools && approved && collecting && (
            <div className="flex flex-col gap-2 rounded-xl border border-dashed border-line p-3">
              <p className="text-xs font-semibold text-muted uppercase">{t('groups.demoTools')}</p>
              <div className="flex gap-2">
                {unpaid.length > 0 && (
                  <button
                    type="button"
                    onClick={simulate}
                    disabled={action.isPending}
                    className="min-h-10 flex-1 rounded-full bg-canvas px-3 text-sm font-semibold disabled:opacity-50"
                  >
                    🧪 {t('groups.simulate')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={expire}
                  disabled={action.isPending}
                  className="min-h-10 flex-1 rounded-full bg-canvas px-3 text-sm font-semibold disabled:opacity-50"
                >
                  ⏰ {t('groups.expireNow')}
                </button>
              </div>
            </div>
          )}

          {errorCode && (
            <p role="alert" className="text-sm text-danger">
              {t(`groups.error.${errorCode}`, { defaultValue: t('agent.errorGeneric') })}
            </p>
          )}
        </section>

        {f.status === 'deadline_missed' && (
          <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft p-4">
            <p className="font-semibold text-danger">⏰ {t('groups.missedTitle')}</p>
            <p className="text-sm">
              {t('groups.missedBody', { collected: formatVnd(f.collected), target: formatVnd(f.targetAmount) })}
            </p>
            {(['extend', 'downgrade', 'refund'] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => decide(a)}
                disabled={action.isPending}
                className="flex min-h-12 flex-col items-start justify-center rounded-xl bg-surface px-4 py-2 text-left shadow-card disabled:opacity-50"
              >
                <span className="text-sm font-semibold">{t(`groups.action.${a}.title`)}</span>
                <span className="text-xs text-muted">
                  {t(`groups.action.${a}.body`, { collected: formatVnd(f.collected) })}
                </span>
              </button>
            ))}
          </section>
        )}

        <Section title={t('groups.plan')}>
          <ul className="flex flex-col gap-1.5 text-sm">
            {f.giftPlan.items.map((i) => (
              <li key={i.productId} className="flex justify-between gap-3">
                <span>🎁 {i.name}</span>
                <span className="shrink-0 tabular-nums">{formatVnd(i.price)}</span>
              </li>
            ))}
          </ul>
          {approved && collecting && (
            <p className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-xs">
              🤖 {t('groups.autoBuy', { max: formatVnd(f.approvedMaxPrice), name: f.organizerName })}
            </p>
          )}
        </Section>

        {features.combinedGroupCard && <GroupCardSection detail={d} />}

        <Section
          title={
            f.openJoin
              ? t('groups.joined', { count: paid.length })
              : t('groups.contributors', { paid: paid.length, members: d.contributions.length })
          }
        >
          {f.openJoin && d.contributions.length === 0 && <p className="text-sm text-muted">{t('groups.noneYet')}</p>}
          <ul className="flex flex-col divide-y divide-line">
            {d.contributions.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <Avatar name={c.name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{c.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {c.status === 'paid'
                      ? c.wish
                        ? `“${c.wish}”`
                        : c.paidAt && formatRelative(c.paidAt, i18n.language, now)
                      : c.status === 'refunded'
                        ? t('groups.refunded')
                        : c.remindedAt
                          ? t('groups.reminded', { when: formatRelative(c.remindedAt, i18n.language, now) })
                          : t('groups.notPaid')}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-sm tabular-nums ${
                    c.status === 'paid' ? 'font-semibold text-success' : 'text-muted'
                  }`}
                >
                  {c.status === 'paid' ? '✓ ' : c.status === 'refunded' ? '↩ ' : '◌ '}
                  {formatVnd(c.amount)}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t('groups.feed')}>
          <ol className="flex flex-col gap-3" aria-live="polite">
            {d.feed.map((item) => (
              <li key={item.id} className="flex gap-3 text-sm">
                <span aria-hidden>{feedIcon[item.kind]}</span>
                <span className="min-w-0 flex-1">{item.text}</span>
                <span className="shrink-0 text-xs text-muted">{formatRelative(item.createdAt, i18n.language, now)}</span>
              </li>
            ))}
          </ol>
        </Section>
      </div>

      <ShareFundSheet open={shareOpen} onClose={() => setShareOpen(false)} title={f.title} slug={f.publicSlug} />
      <ApproveFundSheet open={approveOpen} onClose={() => setApproveOpen(false)} fund={f} />
    </>
  )
}
