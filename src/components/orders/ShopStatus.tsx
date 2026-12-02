import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiFailure, api } from '../../lib/api'
import { formatShortDate } from '../../lib/dates'
import { formatVnd } from '../../lib/format'
import { refundLeft } from '../../lib/refund'
import type { Order } from '../../shared/contracts'

// What the shop is doing with an order (docs/PARTNERS.md §5): waiting for it to accept, a failed delivery with
// the choice of a new slot or a refund, or the refund that came back.
export function ShopStatus({ order: o }: { order: Order }) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const failed = o.status === 'failed'
  const slots = useQuery({
    queryKey: ['orders', o.id, 'slots'],
    queryFn: () => api('GET /orders/:id/slots', { params: { id: o.id } }),
    enabled: failed,
  })
  const [slotId, setSlotId] = useState('')
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['orders'] })
    void qc.invalidateQueries({ queryKey: ['me'] })
    void qc.invalidateQueries({ queryKey: ['wallet'] })
  }
  const reschedule = useMutation({
    mutationFn: () => api('POST /orders/:id/reschedule', { params: { id: o.id }, body: { slotId } }),
    onSuccess: done,
  })
  const refund = useMutation({ mutationFn: () => api('POST /orders/:id/refund', { params: { id: o.id } }), onSuccess: done })
  const err = reschedule.error ?? refund.error
  const shop = o.partnerName ?? t('orderDetail.theShop')

  if (o.status === 'paid' && o.autoFulfil === false)
    return (
      <p className="rounded-[var(--radius-card)] bg-warning-soft px-4 py-3 text-sm text-warning">
        ⏳ {t('orderDetail.waitingShop', { shop })}
      </p>
    )
  if (o.status === 'refunded')
    return (
      <p className="rounded-[var(--radius-card)] bg-canvas px-4 py-3 text-sm text-muted">
        ↩ {t('orderDetail.refunded', { amount: formatVnd(o.refundedAmount ?? o.total) })}
        {o.failReason && <span className="block text-xs">{o.failReason}</span>}
      </p>
    )
  if (!failed)
    return (o.refundedAmount ?? 0) > 0 ? (
      <p className="rounded-[var(--radius-card)] bg-canvas px-4 py-3 text-sm text-muted">
        ↩ {t('orderDetail.partlyRefunded', { amount: formatVnd(o.refundedAmount!) })}
      </p>
    ) : null
  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-danger-soft p-4 text-sm">
      <p className="font-semibold text-danger">⚠️ {t('orderDetail.failed', { shop })}</p>
      {o.failReason && <p className="text-danger">{o.failReason}</p>}
      {(o.refundedAmount ?? 0) > 0 && <p>↩ {t('orderDetail.partlyRefunded', { amount: formatVnd(o.refundedAmount!) })}</p>}
      <p>{t('orderDetail.failedChoose')}</p>
      {slots.data && slots.data.length > 0 && (
        <select
          value={slotId}
          onChange={(e) => setSlotId(e.target.value)}
          className="h-11 rounded-xl border border-line bg-surface px-3"
          aria-label={t('orderDetail.newSlot')}
        >
          <option value="">{t('orderDetail.newSlot')}</option>
          {slots.data.map((s) => (
            <option key={s.slotId} value={s.slotId}>
              {formatShortDate(s.date, i18n.language, true)}, {s.from}–{s.to}
            </option>
          ))}
        </select>
      )}
      {slots.data?.length === 0 && <p className="text-xs text-muted">{t('orderDetail.noSlots')}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!slotId || reschedule.isPending}
          onClick={() => reschedule.mutate()}
          className="h-11 flex-1 rounded-full bg-brand font-semibold text-white disabled:opacity-50"
        >
          {t('orderDetail.reschedule')}
        </button>
        <button
          type="button"
          disabled={refund.isPending}
          onClick={() => refund.mutate()}
          className="h-11 flex-1 rounded-full border border-danger/40 bg-surface font-semibold text-danger disabled:opacity-50"
        >
          {t('orderDetail.refund', { amount: formatVnd(refundLeft(o)) })}
        </button>
      </div>
      {err && <p className="text-danger">{err instanceof ApiFailure ? err.body.message : String(err)}</p>}
    </section>
  )
}
