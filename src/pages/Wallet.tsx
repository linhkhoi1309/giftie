import type { TFunction } from 'i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { TopUpSheet } from '../components/sheets/TopUpSheet'
import { ApiFailure, api } from '../lib/api'
import { daysBetween } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { orderIcon, orderTitle } from '../lib/orders'
import { useLedger, useMe, useOrders, useRecipients, useVouchers } from '../lib/queries'
import type { LedgerKind, Voucher, WalletVoucher } from '../shared/contracts'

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
  const [topUp, setTopUp] = useState(false)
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
      {m && (
        <button
          type="button"
          onClick={() => setTopUp(true)}
          className="mt-4 h-10 w-full rounded-full bg-white/20 text-sm font-semibold text-white hover:bg-white/30"
        >
          ➕ {t('wallet.topUp.button')}
        </button>
      )}
      {m && <TopUpSheet open={topUp} onClose={() => setTopUp(false)} me={m} />}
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
                {orderIcon(o)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{orderTitle(o, t)}</span>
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

// Every voucher in one place: type a code to add one, then what can be used now (yours, the shops', Giftie's), and
// below, greyed, what's used up, paused or recently expired, so a voucher never just disappears
function VoucherList() {
  const { t } = useTranslation()
  const vouchers = useVouchers()
  if (vouchers.isPending) return <SkeletonList rows={3} />
  if (vouchers.isError) return <ErrorState onRetry={() => void vouchers.refetch()} />
  const usable = vouchers.data.filter((v) => v.state === 'usable')
  const other = vouchers.data.filter((v) => v.state !== 'usable')
  return (
    <div className="flex flex-col gap-4">
      <RedeemForm />
      {!vouchers.data.length && <EmptyState icon="🏷️" title={t('wallet.noVouchers')} />}
      {usable.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t('wallet.usableNow', { count: usable.length })}</h2>
          <ul className="flex flex-col gap-2">
            {usable.map((v) => (
              <VoucherCard key={v.id} v={v} />
            ))}
          </ul>
          <p className="text-xs text-muted">{t('wallet.autoApplied')}</p>
        </section>
      )}
      {other.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-muted">{t('wallet.notUsable')}</h2>
          <ul className="flex flex-col gap-2">
            {other.map((v) => (
              <VoucherCard key={v.id} v={v} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function RedeemForm() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const redeem = useMutation({
    mutationFn: (c: string) => api('POST /vouchers/redeem', { body: { code: c } }),
    onSuccess: () => {
      setCode('')
      void qc.invalidateQueries({ queryKey: ['vouchers'] })
      void qc.invalidateQueries({ queryKey: ['shop'] })
    },
  })
  const err = redeem.error
  const errText =
    err instanceof ApiFailure ? t(`wallet.redeemErr.${err.body.error}`, { defaultValue: err.body.message }) : err ? t('wallet.redeemErr.unknown') : null
  return (
    <form
      className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-surface p-3 shadow-card"
      onSubmit={(e) => {
        e.preventDefault()
        if (code.trim()) redeem.mutate(code.trim())
      }}
    >
      <label htmlFor="redeem-code" className="text-sm font-semibold">
        🎟️ {t('wallet.redeemTitle')}
      </label>
      <div className="flex gap-2">
        <input
          id="redeem-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
            if (redeem.isError || redeem.isSuccess) redeem.reset()
          }}
          maxLength={20}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder={t('wallet.redeemPlaceholder')}
          className="h-11 min-w-0 flex-1 rounded-full border border-line bg-canvas px-4 font-mono text-sm uppercase"
        />
        <button
          type="submit"
          disabled={!code.trim() || redeem.isPending}
          className="h-11 shrink-0 rounded-full bg-brand px-5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {redeem.isPending ? '…' : t('wallet.redeem')}
        </button>
      </div>
      {errText && (
        <p role="alert" className="text-xs text-danger">
          {errText}
        </p>
      )}
      {redeem.data && (
        <p role="status" className="text-xs text-success">
          ✓{' '}
          {redeem.data.alreadyPublic
            ? t('wallet.redeemedPublic', { code: redeem.data.voucher.code })
            : t('wallet.redeemed', { code: redeem.data.voucher.code })}
        </p>
      )}
    </form>
  )
}

function VoucherCard({ v }: { v: WalletVoucher }) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const today = me.data?.today // the user's shifted date (time machine), not the device clock
  const daysLeft = today ? daysBetween(today, v.expiresAt.slice(0, 10)) : Infinity
  const live = v.state === 'usable'
  const from = v.source === 'mine' ? t('wallet.fromMine') : v.source === 'giftie' ? t('wallet.fromGiftie') : (v.shopName ?? '')
  return (
    <li className={`flex overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card ${live ? '' : 'opacity-60'}`}>
      <span
        className={`grid w-24 shrink-0 place-items-center border-r-2 border-dashed border-line px-2 text-center font-mono text-sm font-bold ${live ? 'bg-brand-soft text-brand' : 'bg-canvas text-muted'}`}
      >
        {v.code}
      </span>
      <span className="min-w-0 flex-1 px-3 py-2.5">
        <span className="block text-sm font-medium">{v.title}</span>
        <span className="block text-xs text-muted">{voucherRule(v, t)}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="rounded-full bg-canvas px-2 py-0.5 font-medium text-muted">
            {v.source === 'shop' ? '🏪' : v.source === 'giftie' ? '🎁' : '👛'} {from}
          </span>
          {v.redeemed && <span className="text-muted">🎟️ {t('wallet.byCode')}</span>}
          {live ? (
            <>
              <span className="text-muted">{t('wallet.expires', { date: dateLabel(v.expiresAt, i18n.language) })}</span>
              {daysLeft <= 3 && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning">{t('wallet.expiringSoon')}</span>
              )}
              {v.perUserLimit !== undefined && v.perUserLimit > 1 && (
                <span className="text-muted">{t('wallet.usesLeft', { count: v.perUserLimit - v.timesUsed })}</span>
              )}
            </>
          ) : (
            <span className="rounded-full bg-canvas px-2 py-0.5 font-semibold text-muted">
              {t(`wallet.state.${v.state}`, {
                date: dateLabel(v.state === 'upcoming' && v.startsAt ? v.startsAt : v.expiresAt, i18n.language),
              })}
            </span>
          )}
        </span>
      </span>
    </li>
  )
}
