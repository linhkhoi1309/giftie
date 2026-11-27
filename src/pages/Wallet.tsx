import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { daysBetween } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { useLedger, useMe, useOrders, useRecipients, useVouchers } from '../lib/queries'
import type { LedgerKind, Voucher } from '../shared/contracts'

const TABS = ['orders', 'ledger', 'vouchers'] as const
type Tab = (typeof TABS)[number]

const ledgerIcon: Record<LedgerKind, string> = {
  gift_payment: '🎁',
  transfer: '🧧',
  contribution: '👥',
  auto_buy: '🛒',
  refund: '↩️',
  topup: '➕',
}

const dateLabel = (iso: string, lang: string) =>
  new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  })

// Wallet tab (DESIGN.md §4.9): demo balance + monthly spend, then Orders / Ledger / Vouchers. The tab lives in
// the URL (?tab=ledger) so Back and shared links keep it.
export default function WalletPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.find((x) => x === params.get('tab')) ?? 'orders'

  return (
    <div className="flex flex-col gap-4 p-4">
      <BalanceCard />
      <div role="tablist" className="grid grid-cols-3 gap-1 rounded-full bg-surface p-1 shadow-card">
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={tab === x}
            onClick={() => setParams(x === 'orders' ? {} : { tab: x }, { replace: true })}
            className={`min-h-10 rounded-full text-sm font-semibold ${tab === x ? 'bg-brand text-white' : 'text-muted'}`}
          >
            {t(`wallet.tab.${x}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'orders' && <OrdersList />}
        {tab === 'ledger' && <LedgerList />}
        {tab === 'vouchers' && <VoucherList />}
      </div>
    </div>
  )
}

function BalanceCard() {
  const { t } = useTranslation()
  const me = useMe()
  const m = me.data
  const usedPct = m ? Math.min(100, Math.round((m.monthSpent / m.monthlyCap) * 100)) : 0
  return (
    <section className="rounded-[var(--radius-card)] bg-gradient-to-br from-brand to-brand-strong p-5 text-white shadow-raised">
      <p className="flex items-center justify-between text-sm text-white/80">
        {t('wallet.balance')}
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-medium text-white">
          {t('confirm.demoWallet')}
        </span>
      </p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{m ? formatVnd(m.walletBalance) : '—'}</p>
      {m && (
        <div className="mt-4">
          <p className="flex justify-between text-xs text-white/80">
            <span>{t('wallet.monthSpent')}</span>
            <span className="tabular-nums">
              {formatVnd(m.monthSpent)} / {formatVnd(m.monthlyCap)}
            </span>
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-white" style={{ width: `${usedPct}%` }} />
          </div>
          <p className="mt-2 text-xs text-white/80">{t('wallet.txnCap', { cap: formatVnd(m.txnCap) })}</p>
        </div>
      )}
      {/* TODO(B1.3): "Top up with MoMo (sandbox)" once POST /wallet/topup/momo exists */}
    </section>
  )
}

function OrdersList() {
  const { t, i18n } = useTranslation()
  const orders = useOrders()
  const recipients = useRecipients()
  if (orders.isPending) return <SkeletonList rows={3} />
  if (orders.isError) return <ErrorState onRetry={() => void orders.refetch()} />
  if (!orders.data.length)
    return (
      <EmptyState
        icon="🎁"
        title={t('wallet.noOrders')}
        action={
          <Link to="/agent" className="rounded-full bg-brand px-5 py-2.5 font-semibold text-white">
            {t('wallet.firstGift')}
          </Link>
        }
      />
    )
  const sorted = [...orders.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return (
    <ul className="flex flex-col gap-2">
      {sorted.map((o) => {
        const who = recipients.data?.find((r) => r.id === o.recipientId)?.name
        return (
          <li key={o.id}>
            <Link
              to={`/orders/${o.id}`}
              className="flex items-center gap-3 rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-card"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-lg" aria-hidden>
                {o.type === 'transfer' ? '🧧' : o.type === 'group' ? '👥' : '🎁'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{o.items.map((i) => i.name).join(', ')}</span>
                <span className="block text-xs text-muted">
                  {who ? `${who} · ` : ''}
                  {dateLabel(o.createdAt, i18n.language)}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-sm font-semibold tabular-nums">{formatVnd(o.total)}</span>
                <OrderStatusChip status={o.status} />
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function LedgerList() {
  const { t, i18n } = useTranslation()
  const ledger = useLedger()
  if (ledger.isPending) return <SkeletonList rows={4} />
  if (ledger.isError) return <ErrorState onRetry={() => void ledger.refetch()} />
  if (!ledger.data.length) return <EmptyState icon="📒" title={t('wallet.noLedger')} />
  return (
    <ul className="flex flex-col divide-y divide-line rounded-[var(--radius-card)] bg-surface px-4 shadow-card">
      {ledger.data.map((e) => {
        const row = (
          <>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-canvas" aria-hidden>
              {ledgerIcon[e.kind]}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{e.note ?? t(`wallet.kind.${e.kind}`)}</span>
              <span className="block text-xs text-muted">
                {t(`wallet.kind.${e.kind}`)} · {dateLabel(e.createdAt, i18n.language)}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end">
              <span className={`text-sm font-semibold tabular-nums ${e.amount > 0 ? 'text-success' : ''}`}>
                {e.amount > 0 ? '+' : ''}
                {formatVnd(e.amount)}
              </span>
              <span className="text-[11px] text-muted tabular-nums">{formatVnd(e.balanceAfter)}</span>
            </span>
          </>
        )
        return (
          <li key={e.id}>
            {e.orderId ? (
              <Link to={`/orders/${e.orderId}`} className="flex items-center gap-3 py-3">
                {row}
              </Link>
            ) : (
              <div className="flex items-center gap-3 py-3">{row}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function voucherRule(v: Voucher, t: TFunction) {
  const parts: string[] = []
  if (v.type === 'percent') parts.push(t('wallet.vPercent', { value: v.value }))
  if (v.maxDiscount) parts.push(t('wallet.vMax', { amount: formatVnd(v.maxDiscount) }))
  if (v.minSpend) parts.push(t('wallet.vMin', { amount: formatVnd(v.minSpend) }))
  if (!v.stackable) parts.push(t('wallet.vNoStack'))
  if (v.scope.groupOnly) parts.push(t('wallet.vGroupOnly'))
  return parts.join(' · ')
}

function VoucherList() {
  const { t, i18n } = useTranslation()
  const vouchers = useVouchers()
  const me = useMe()
  if (vouchers.isPending) return <SkeletonList rows={3} />
  if (vouchers.isError) return <ErrorState onRetry={() => void vouchers.refetch()} />
  if (!vouchers.data.length) return <EmptyState icon="🏷️" title={t('wallet.noVouchers')} />
  const today = me.data?.today // the user's shifted date (time machine), not the device clock
  const sorted = [...vouchers.data].sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
  return (
    <ul className="flex flex-col gap-2">
      {sorted.map((v) => {
        const daysLeft = today ? daysBetween(today, v.expiresAt.slice(0, 10)) : Infinity
        return (
          <li key={v.id} className="flex overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card">
            <span className="grid w-24 shrink-0 place-items-center border-r-2 border-dashed border-line bg-brand-soft px-2 text-center font-mono text-sm font-bold text-brand">
              {v.code}
            </span>
            <span className="min-w-0 flex-1 px-3 py-2.5">
              <span className="block text-sm font-medium">{v.title}</span>
              <span className="block text-xs text-muted">{voucherRule(v, t)}</span>
              <span className="mt-1 flex items-center gap-2 text-xs">
                <span className="text-muted">
                  {t('wallet.expires', { date: dateLabel(v.expiresAt, i18n.language) })}
                </span>
                {daysLeft <= 3 && (
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning">
                    {t('wallet.expiringSoon')}
                  </span>
                )}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
