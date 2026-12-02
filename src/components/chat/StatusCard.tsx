import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { formatShortDate } from '../../lib/dates'
import { formatVnd } from '../../lib/format'
import { useOrder } from '../../lib/queries'
import { publicCardUrl, shareLink } from '../../lib/share'
import type { OrderStatus } from '../../shared/contracts'

// After payment (DESIGN.md §4.3): paid ✓ · delivery scheduled ✓ · card link, with View order and Share card.
// Used for the agent's `status` block and by ApprovalCard once its order is paid.
export function StatusCard({ orderId, status, cardUrl }: { orderId: string; status: OrderStatus; cardUrl?: string }) {
  const { t, i18n } = useTranslation()
  const order = useOrder(orderId)
  const [copied, setCopied] = useState(false)
  const slot = order.data?.deliverySlot
  const slug = order.data?.card?.publicSlug
  const url = cardUrl ?? (slug ? publicCardUrl(slug) : undefined)

  async function share() {
    if (!url) return
    if ((await shareLink(url, t('status.shareTitle'))) !== 'copied') return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const done = (label: string) => (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success text-xs text-white">✓</span>
      <span>{label}</span>
    </li>
  )

  if (status === 'cancelled' || order.data?.status === 'cancelled') {
    return (
      <section className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line bg-canvas p-4 text-sm">
        <span className="text-muted">✕ {t('orders.status.cancelled')}</span>
        <Link
          to={`/orders/${orderId}`}
          className="tap shrink-0 rounded-full border border-line bg-surface px-3 text-xs font-semibold"
        >
          {t('status.viewOrder')}
        </Link>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-success/30 bg-success-soft p-4">
      <ul className="flex flex-col gap-2 text-sm">
        {done(order.data ? t('status.paidAmount', { amount: formatVnd(order.data.total) }) : t(`orders.status.paid`))}
        {slot
          ? done(
              t('status.scheduled', {
                when: `${formatShortDate(slot.date, i18n.language, true)} · ${slot.from}–${slot.to}`,
              }),
            )
          : status !== 'paid' && done(t(`orders.status.${status}`))}
        {url && done(t('status.cardReady'))}
      </ul>
      <div className="flex gap-2">
        <Link
          to={`/orders/${orderId}`}
          className="grid min-h-10 flex-1 place-items-center rounded-full border border-line bg-surface px-3 text-sm font-semibold"
        >
          {t('status.viewOrder')}
        </Link>
        {url && (
          <button
            type="button"
            onClick={() => void share()}
            className="min-h-10 flex-1 rounded-full bg-brand px-3 text-sm font-semibold text-white"
          >
            {copied ? `✓ ${t('status.copied')}` : `💌 ${t('status.shareCard')}`}
          </button>
        )}
      </div>
    </section>
  )
}
