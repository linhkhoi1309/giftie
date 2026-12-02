import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AccountMenu } from '../components/web/AccountMenu'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { formatRelative, formatVnd, formatVndShort } from '../lib/format'
import { orderIcon, orderTitle } from '../lib/orders'
import { useAdminOverview, useMe } from '../lib/queries'
import { useAdminDisputes, useAdminReview } from '../lib/partnerQueries'
import type { OrderStatus } from '../shared/contracts'
import { AdminAccounts, AdminAudit, AdminDisputes, AdminPartners, AdminReview, AdminVouchers } from './AdminShops'

type Tab = 'overview' | 'shops' | 'review' | 'accounts' | 'vouchers' | 'disputes' | 'audit'
const TABS: Tab[] = ['overview', 'shops', 'review', 'accounts', 'vouchers', 'disputes', 'audit']

const CLOUDWATCH =
  'https://ap-southeast-1.console.aws.amazon.com/cloudwatch/home?region=ap-southeast-1#dashboards/dashboard/giftie'

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl bg-surface p-5 shadow-card ${className}`}>
      <h2 className="mb-3 text-sm font-semibold text-muted uppercase">{title}</h2>
      {children}
    </section>
  )
}

// One labelled bar per key, as a share of the largest
function Bars({ counts, label }: { counts: Record<string, number>; label: (key: string) => string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...rows.map(([, n]) => n))
  if (!rows.length) return <p className="text-sm text-muted">—</p>
  return (
    <ul className="flex flex-col gap-2">
      {rows.map(([key, n]) => (
        <li key={key} className="grid grid-cols-[minmax(7rem,10rem)_1fr_2.5rem] items-center gap-3 text-sm">
          <span className="truncate text-muted">{label(key)}</span>
          <span className="h-2.5 rounded-full bg-brand/80" style={{ width: `${Math.max(4, (n / max) * 100)}%` }} />
          <span className="text-right font-medium tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  )
}

const th = 'px-3 py-2 text-left text-xs font-medium text-muted'
const td = 'px-3 py-2.5 align-middle'

// Admin dashboard (SPEC §5.22), a desktop web page (WideShell, not the phone column), view only: every account's
// users, money, orders, funds and agent use, plus the cross-account money check. Only the Cognito group "admin"
// sees it; the API refuses everyone else.
export default function AdminPage() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const admin = me.data?.isAdmin === true
  const overview = useAdminOverview(admin)
  const o = overview.data
  const lang = i18n.language
  const [tab, setTab] = useState<Tab>('overview')
  const review = useAdminReview(admin)
  const disputes = useAdminDisputes(admin)
  const badge: Partial<Record<Tab, number>> = {
    review: admin ? (review.data?.products.length ?? 0) + (review.data?.vouchers.length ?? 0) : 0,
    // Only what needs action (failed deliveries), not every delivered order a user could still dispute
    disputes: admin ? (disputes.data?.filter((o) => o.status === 'failed').length ?? 0) : 0,
  }

  const header = (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-3">
        <span className="text-2xl" aria-hidden>
          🎁
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold">{t('admin.webTitle')}</h1>
          {o && (
            <p className="text-xs text-muted">
              {t('admin.generated', { when: formatRelative(o.generatedAt, lang) })}
              {o.truncated && ` · ${t('admin.truncated')}`}
            </p>
          )}
        </div>
        {admin && (
          <button
            type="button"
            onClick={() => void overview.refetch()}
            disabled={overview.isFetching}
            className="rounded-full border border-brand/30 px-4 py-1.5 text-sm font-semibold text-brand disabled:opacity-50"
          >
            {overview.isFetching ? '…' : `↻ ${t('admin.refresh')}`}
          </button>
        )}
        <a
          href={CLOUDWATCH}
          target="_blank"
          rel="noreferrer"
          className="hidden rounded-full border border-line px-4 py-1.5 text-sm font-semibold sm:inline-block"
        >
          📈 CloudWatch ↗
        </a>
        <AccountMenu portal="admin" />
      </div>
      {admin && (
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6" role="tablist">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm font-semibold ${
                tab === id ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t(`adminShops.tabs.${id}`)}
              {!!badge[id] && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-[11px] text-white">{badge[id]}</span>}
            </button>
          ))}
        </nav>
      )}
    </header>
  )
  const body = (children: ReactNode) => (
    <>
      {header}
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6">{children}</div>
    </>
  )

  if (me.isPending || (admin && overview.isPending)) return body(<SkeletonList rows={8} />)
  if (!admin)
    return body(
      <p className="rounded-2xl bg-surface p-10 text-center text-muted shadow-card">🔒 {t('admin.notAllowed')}</p>,
    )
  if (tab === 'shops') return body(<AdminPartners />)
  if (tab === 'review') return body(<AdminReview />)
  if (tab === 'vouchers') return body(<AdminVouchers />)
  if (tab === 'disputes') return body(<AdminDisputes />)
  if (tab === 'audit') return body(<AdminAudit />)
  if (overview.isError || !o) return body(<ErrorState onRetry={() => void overview.refetch()} />)
  if (tab === 'accounts') return body(<AdminAccounts rows={o.users.rows} />)

  const tiles: [string, string, string?][] = [
    [t('admin.users'), String(o.users.total), t('admin.usersSplit', { real: o.users.selfSignedUp, demo: o.users.demo })],
    [t('admin.new7d'), String(o.users.new7d), t('admin.active7d', { count: o.users.active7d })],
    [t('admin.paid7d'), formatVndShort(o.money.paid7d), t('admin.paidToday', { amount: formatVndShort(o.money.paidToday) })],
    [t('admin.openFunds'), String(o.funds.open), t('admin.collected', { amount: formatVndShort(o.funds.collected) })],
    [t('admin.chats7d'), String(o.agent.conversations7d), t('admin.chatUsers', { count: o.agent.chatUsers7d })],
    [t('admin.wallets'), formatVndShort(o.money.walletTotal), t('admin.refunds', { amount: formatVndShort(o.money.refunds7d) })],
  ]

  return body(
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-2xl bg-surface p-4 shadow-card">
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
            {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
          </div>
        ))}
      </div>

      {o.moneyCheck.problems.length ? (
        <div role="alert" className="rounded-2xl bg-danger-soft p-5 text-sm text-danger">
          <p className="font-semibold">⚠️ {t('admin.moneyProblems', { count: o.moneyCheck.problems.length })}</p>
          <ul className="mt-2 list-disc pl-5">
            {o.moneyCheck.problems.slice(0, 30).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-2xl bg-success-soft px-5 py-3 text-sm font-medium text-success">
          ✓ {t('admin.moneyOk', { count: o.moneyCheck.accounts })}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={t('admin.usersTitle', { demo: o.users.demo, real: o.users.selfSignedUp })} className="lg:col-span-2">
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>{t('admin.account')}</th>
                  <th className={`${th} text-right`}>{t('admin.wallet')}</th>
                  <th className={`${th} text-right`}>{t('admin.spentMonth')}</th>
                  <th className={`${th} text-right`}>{t('admin.orders')}</th>
                  <th className={`${th} text-right`}>{t('admin.fundsCol')}</th>
                  <th className={`${th} text-right`}>{t('admin.lastActive')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {o.users.rows.map((u) => (
                  <tr key={u.userId} className="hover:bg-canvas">
                    <td className={td}>
                      <span className="font-medium">{u.name}</span>{' '}
                      {u.demo && <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-muted">demo</span>}
                      <span className="block text-xs text-muted">{u.userId}</span>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{formatVnd(u.wallet)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatVnd(u.monthSpent)}</td>
                    <td className={`${td} text-right tabular-nums`}>{u.orders}</td>
                    <td className={`${td} text-right tabular-nums`}>{u.funds}</td>
                    <td className={`${td} text-right text-xs text-muted`}>
                      {u.lastActive ? formatRelative(u.lastActive, lang) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="flex flex-col gap-6">
          <Card title={t('admin.ordersByStatus')}>
            <Bars counts={o.orders.byStatus} label={(k) => t(`orders.status.${k as OrderStatus}`, { defaultValue: k })} />
          </Card>
          <Card title={t('admin.fundsTitle', { collected: formatVnd(o.funds.collected) })}>
            <Bars counts={o.funds.byStatus} label={(k) => t(`groups.status.${k}`, { defaultValue: k })} />
            {o.funds.dueIn3Days > 0 && (
              <p className="mt-3 text-xs text-muted">⏰ {t('admin.fundsDue', { count: o.funds.dueIn3Days })}</p>
            )}
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={t('admin.recentOrders', { total: o.orders.total })} className="lg:col-span-2">
          {o.orders.recent.length === 0 ? (
            <p className="text-sm text-muted">—</p>
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={th}>{t('admin.when')}</th>
                    <th className={th}>{t('admin.account')}</th>
                    <th className={th}>{t('admin.order')}</th>
                    <th className={`${th} text-right`}>{t('admin.total')}</th>
                    <th className={`${th} text-right`}>{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {o.orders.recent.map((r) => (
                    <tr key={`${r.userId}-${r.id}`} className="hover:bg-canvas">
                      <td className={`${td} text-xs whitespace-nowrap text-muted`}>{formatRelative(r.createdAt, lang)}</td>
                      <td className={`${td} max-w-[12rem] truncate text-xs`}>{r.userId}</td>
                      <td className={`${td} max-w-[22rem]`}>
                        <span className="mr-1" aria-hidden>
                          {orderIcon(r)}
                        </span>
                        <span className="truncate">{orderTitle(r, t)}</span>
                        {r.recipientName && <span className="text-xs text-muted"> → {r.recipientName}</span>}
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{formatVnd(r.total)}</td>
                      <td className={`${td} text-right`}>
                        <OrderStatusChip status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={t('admin.agentTitle')}>
          <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
            {(
              [
                [t('admin.agentChats'), o.agent.conversations7d],
                [t('admin.agentUsers'), o.agent.chatUsers7d],
                [t('admin.agentSteps'), o.agent.toolSteps],
                [t('admin.agentAvg'), `${o.agent.avgToolMs} ms`],
                [t('admin.agentGuardrails'), o.agent.guardrailSteps],
              ] as [string, ReactNode][]
            ).map(([label, value]) => (
              <div key={label} className="rounded-xl bg-canvas p-3">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mb-2 text-xs font-medium text-muted">{t('admin.topTools')}</p>
          <Bars counts={Object.fromEntries(o.agent.topTools.map((x) => [x.tool, x.count]))} label={(k) => k} />
          <a href={CLOUDWATCH} target="_blank" rel="noreferrer" className="mt-4 text-sm font-semibold text-brand">
            📈 {t('admin.cloudwatch')} ↗
          </a>
        </Card>
      </div>
    </>,
  )
}
