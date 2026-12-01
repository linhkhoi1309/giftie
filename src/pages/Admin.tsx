import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { formatRelative, formatVnd, formatVndShort } from '../lib/format'
import { orderIcon, orderTitle } from '../lib/orders'
import { useAdminOverview, useMe } from '../lib/queries'
import type { OrderStatus } from '../shared/contracts'

const CLOUDWATCH =
  'https://ap-southeast-1.console.aws.amazon.com/cloudwatch/home?region=ap-southeast-1#dashboards/dashboard/giftie'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">{children}</div>
    </section>
  )
}

// One labelled bar per key, as a share of the largest
function Bars({ counts, label }: { counts: Record<string, number>; label: (key: string) => string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...rows.map(([, n]) => n))
  if (!rows.length) return <p className="text-sm text-muted">—</p>
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map(([key, n]) => (
        <li key={key} className="grid grid-cols-[8rem_1fr_2rem] items-center gap-2 text-sm">
          <span className="truncate text-muted">{label(key)}</span>
          <span className="h-2 rounded-full bg-brand/80" style={{ width: `${(n / max) * 100}%` }} />
          <span className="text-right tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  )
}

// Admin dashboard (SPEC §5.22), view only: every account's users, money, orders, funds and agent use, plus the
// cross-account money check. Only accounts in the Cognito group "admin" see it; the API refuses everyone else.
export default function AdminPage() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const admin = me.data?.isAdmin === true
  const overview = useAdminOverview(admin)
  const header = (
    <PageHeader
      title={t('admin.title')}
      action={
        admin ? (
          <button
            type="button"
            onClick={() => void overview.refetch()}
            disabled={overview.isFetching}
            className="px-3 text-sm font-semibold text-brand disabled:opacity-50"
          >
            {overview.isFetching ? '…' : `↻ ${t('admin.refresh')}`}
          </button>
        ) : undefined
      }
    />
  )

  if (me.isPending || (admin && overview.isPending))
    return (
      <>
        {header}
        <SkeletonList rows={6} />
      </>
    )
  if (!admin)
    return (
      <>
        {header}
        <EmptyState icon="🔒" title={t('admin.notAllowed')} />
      </>
    )
  if (overview.isError || !overview.data)
    return (
      <>
        {header}
        <ErrorState onRetry={() => void overview.refetch()} />
      </>
    )

  const o = overview.data
  const lang = i18n.language
  const tiles: [string, string][] = [
    [t('admin.users'), String(o.users.total)],
    [t('admin.new7d'), String(o.users.new7d)],
    [t('admin.paid7d'), formatVndShort(o.money.paid7d)],
    [t('admin.openFunds'), String(o.funds.open)],
    [t('admin.chats7d'), String(o.agent.conversations7d)],
    [t('admin.wallets'), formatVndShort(o.money.walletTotal)],
  ]

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 p-4">
        <p className="px-1 text-xs text-muted">
          {t('admin.generated', { when: formatRelative(o.generatedAt, lang) })}
          {o.truncated && ` · ${t('admin.truncated')}`}
        </p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {tiles.map(([label, value]) => (
            <div key={label} className="rounded-[var(--radius-card)] bg-surface p-3 shadow-card">
              <p className="text-xs text-muted">{label}</p>
              <p className="text-xl font-bold tabular-nums">{value}</p>
            </div>
          ))}
        </div>

        {o.moneyCheck.problems.length ? (
          <div role="alert" className="rounded-[var(--radius-card)] bg-danger-soft p-4 text-sm text-danger">
            <p className="font-semibold">⚠️ {t('admin.moneyProblems', { count: o.moneyCheck.problems.length })}</p>
            <ul className="mt-2 list-disc pl-5">
              {o.moneyCheck.problems.slice(0, 20).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="rounded-[var(--radius-card)] bg-success-soft p-4 text-sm font-medium text-success">
            ✓ {t('admin.moneyOk', { count: o.moneyCheck.accounts })}
          </p>
        )}

        <Section title={t('admin.usersTitle', { demo: o.users.demo, real: o.users.selfSignedUp })}>
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1.5 font-medium">{t('admin.account')}</th>
                  <th className="py-1.5 text-right font-medium">{t('admin.wallet')}</th>
                  <th className="py-1.5 text-right font-medium">{t('admin.spentMonth')}</th>
                  <th className="py-1.5 text-right font-medium">{t('admin.orders')}</th>
                  <th className="py-1.5 text-right font-medium">{t('admin.lastActive')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {o.users.rows.map((u) => (
                  <tr key={u.userId}>
                    <td className="py-2">
                      <span className="block font-medium">
                        {u.name}{' '}
                        {u.demo && <span className="rounded bg-canvas px-1.5 text-[10px] text-muted">demo</span>}
                      </span>
                      <span className="block max-w-[14rem] truncate text-xs text-muted">{u.userId}</span>
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatVnd(u.wallet)}</td>
                    <td className="py-2 text-right tabular-nums">{formatVnd(u.monthSpent)}</td>
                    <td className="py-2 text-right tabular-nums">{u.orders}</td>
                    <td className="py-2 text-right text-xs text-muted">
                      {u.lastActive ? formatRelative(u.lastActive, lang) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title={t('admin.recentOrders', { total: o.orders.total })}>
          {o.orders.recent.length === 0 ? (
            <p className="text-sm text-muted">—</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {o.orders.recent.map((r) => (
                <li key={`${r.userId}-${r.id}`} className="flex items-center gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <span aria-hidden>{orderIcon(r)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{orderTitle(r, t)}</span>
                    <span className="block truncate text-xs text-muted">
                      {r.userId} · {formatRelative(r.createdAt, lang)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums">{formatVnd(r.total)}</span>
                    <OrderStatusChip status={r.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('admin.ordersByStatus')}>
          <Bars counts={o.orders.byStatus} label={(k) => t(`orders.status.${k as OrderStatus}`, { defaultValue: k })} />
        </Section>

        <Section title={t('admin.fundsTitle', { collected: formatVnd(o.funds.collected) })}>
          <Bars counts={o.funds.byStatus} label={(k) => t(`groups.status.${k}`, { defaultValue: k })} />
          {o.funds.dueIn3Days > 0 && (
            <p className="mt-2 text-xs text-muted">⏰ {t('admin.fundsDue', { count: o.funds.dueIn3Days })}</p>
          )}
        </Section>

        <Section title={t('admin.agentTitle')}>
          <p className="mb-3 text-sm">
            {t('admin.agentSummary', {
              chats: o.agent.conversations7d,
              users: o.agent.chatUsers7d,
              steps: o.agent.toolSteps,
              ms: o.agent.avgToolMs,
              guardrails: o.agent.guardrailSteps,
            })}
          </p>
          <Bars counts={Object.fromEntries(o.agent.topTools.map((x) => [x.tool, x.count]))} label={(k) => k} />
          <a
            href={CLOUDWATCH}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-block text-sm font-semibold text-brand"
          >
            📈 {t('admin.cloudwatch')} ↗
          </a>
        </Section>

        <p className="px-1 text-xs text-muted">
          {t('admin.money', {
            today: formatVnd(o.money.paidToday),
            week: formatVnd(o.money.paid7d),
            refunds: formatVnd(o.money.refunds7d),
          })}
        </p>
      </div>
    </>
  )
}
