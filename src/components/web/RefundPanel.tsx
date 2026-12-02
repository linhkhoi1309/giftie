import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatVnd } from '../../lib/format'
import { refundLeft, refundSplit, type RefundPayer } from '../../lib/refund'
import type { Order } from '../../shared/contracts'
import { Button, Input } from './Web'

const MIN_REFUND = 1_000 // the API's lowest refund (SPEC §9.2 D23)

export interface RefundInput {
  amount: number
  reason: string
  payer: RefundPayer
}

// A refund, full or partial, with a required reason and, before confirming, who gives the money back: the same
// split the server applies (src/lib/refund.ts). An admin can also choose Giftie pays; a shop always pays its part.
export function RefundPanel({
  order,
  canChoosePayer,
  busy,
  onConfirm,
  onCancel,
}: {
  order: Pick<Order, 'total' | 'settled' | 'refundedAmount' | 'refundedByShop'>
  canChoosePayer: boolean
  busy?: boolean
  onConfirm: (r: RefundInput) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const left = refundLeft(order)
  const [amount, setAmount] = useState(left)
  const [reason, setReason] = useState('')
  const [payer, setPayer] = useState<RefundPayer>('shop')
  const amountOk = Number.isInteger(amount) && amount >= MIN_REFUND && amount <= left
  const valid = amountOk && reason.trim().length > 0
  const split = refundSplit(order, Math.min(Math.max(amount || 0, 0), left), payer)
  return (
    <form
      role="alertdialog"
      aria-label={t('refund.title')}
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onConfirm({ amount, reason: reason.trim(), payer })
      }}
      className="mt-2 flex flex-col gap-3 rounded-xl border border-danger/30 bg-danger-soft p-3 text-sm"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold">{t('refund.amount')}</span>
          <Input
            type="number"
            min={MIN_REFUND}
            max={left}
            step={1_000}
            value={Number.isFinite(amount) ? amount : ''}
            onChange={(e) => setAmount(Math.round(Number(e.target.value)))}
            className="w-40"
          />
        </label>
        <div className="flex gap-1 pb-1">
          <Button tone="ghost" onClick={() => setAmount(left)}>
            {t('refund.all', { amount: formatVnd(left) })}
          </Button>
          <Button tone="ghost" onClick={() => setAmount(Math.round(left / 2 / 1_000) * 1_000)}>
            {t('refund.half')}
          </Button>
        </div>
      </div>
      {order.refundedAmount ? (
        <p className="text-xs text-muted">{t('refund.already', { amount: formatVnd(order.refundedAmount), total: formatVnd(order.total) })}</p>
      ) : null}
      <Input
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={160}
        placeholder={t('refund.reason')}
        aria-label={t('refund.reason')}
        required
      />
      {canChoosePayer && order.settled && (
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1 text-xs font-semibold">{t('refund.whoPays')}</legend>
          {(['shop', 'giftie'] as const).map((p) => (
            <label key={p} className="flex items-center gap-1.5">
              <input type="radio" name="payer" checked={payer === p} onChange={() => setPayer(p)} />
              {t(`refund.payer.${p}`)}
            </label>
          ))}
        </fieldset>
      )}
      {/* Who pays, only for an amount that can be refunded: an invalid one gets its reason instead (U1, U2) */}
      {amountOk ? (
        <p className="rounded-lg bg-surface px-3 py-2 text-xs leading-relaxed">
          {order.settled ? (
            <>
              {t('refund.customerGets', { amount: formatVnd(amount) })} · {t('refund.shopPays', { amount: formatVnd(split.shop) })} ·{' '}
              {split.giftie >= 0
                ? t('refund.giftiePays', { amount: formatVnd(split.giftie) })
                : t('refund.giftieGetsBack', { amount: formatVnd(-split.giftie) })}
            </>
          ) : (
            t('refund.beforeDelivery', { amount: formatVnd(amount) })
          )}
        </p>
      ) : (
        <p role="alert" className="text-xs text-danger">
          {amount > left
            ? t('refund.tooMuch', { amount: formatVnd(left) })
            : t('refund.tooLittle', { min: formatVnd(MIN_REFUND), max: formatVnd(left) })}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" tone="danger" disabled={!valid || busy} className="!bg-danger !text-white">
          {busy ? '…' : t('refund.confirm', { amount: formatVnd(amount || 0) })}
        </Button>
        <Button tone="ghost" onClick={onCancel}>
          {t('web.cancel')}
        </Button>
      </div>
    </form>
  )
}
