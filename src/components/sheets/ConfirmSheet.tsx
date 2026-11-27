import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ApiFailure, api } from '../../lib/api'
import { formatShortDate } from '../../lib/dates'
import { formatVnd } from '../../lib/format'
import { useMe, useOrder, useRecipient } from '../../lib/queries'
import demo from '../../shared/demo-accounts.json'
import type { ApiResponse } from '../../shared/contracts'
import { ErrorState, SkeletonList } from '../shell/States'
import { Sheet } from './Sheet'

const PIN_LENGTH = 6

type PaidOrder = ApiResponse<'POST /orders/:id/approve'>

interface ConfirmSheetProps {
  open: boolean
  onClose: () => void
  orderId: string
  onPaid?: (order: PaidOrder) => void // the order query is updated either way
}

// Confirm & pay (DESIGN.md §4.5): the only place money moves, always with a PIN. Caps are shown here for the user;
// the server re-checks PIN, caps and balance on approve and its answer wins.
export function ConfirmSheet(props: ConfirmSheetProps) {
  return props.open ? <Confirm {...props} /> : null
}

function Confirm({ onClose, orderId, onPaid }: ConfirmSheetProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const order = useOrder(orderId)
  const me = useMe()
  const recipient = useRecipient(order.data?.recipientId ?? '')
  const [pin, setPin] = useState('')
  const pinRef = useRef<HTMLInputElement>(null)

  const approve = useMutation({
    mutationFn: () => api('POST /orders/:id/approve', { params: { id: orderId }, body: { pin } }),
    onSuccess: (paid) => {
      queryClient.setQueryData(['orders', orderId], paid)
      void queryClient.invalidateQueries({ queryKey: ['me'] })
      void queryClient.invalidateQueries({ queryKey: ['ledger'] })
      void queryClient.invalidateQueries({ queryKey: ['orders'], exact: true })
      onPaid?.(paid)
      onClose()
    },
    onError: () => {
      setPin('')
      pinRef.current?.focus()
    },
  })

  const o = order.data
  const m = me.data
  // Same order as the server: per-payment cap, monthly cap, balance
  const blocked =
    o && m
      ? o.total > m.txnCap
        ? t('confirm.overTxnCap', { cap: formatVnd(m.txnCap) })
        : m.monthSpent + o.total > m.monthlyCap
          ? t('confirm.overMonthlyCap', { cap: formatVnd(m.monthlyCap), spent: formatVnd(m.monthSpent) })
          : o.total > m.walletBalance
            ? t('confirm.insufficient', { balance: formatVnd(m.walletBalance) })
            : null
      : null
  const errorCode = approve.error instanceof ApiFailure ? approve.error.body.error : approve.error ? 'unknown' : null
  const canPay = !!o && !!m && !blocked && pin.length === PIN_LENGTH && !approve.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    if (canPay) approve.mutate()
  }

  const firstLine = o?.card?.message.split('\n')[0]

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('confirm.title')}
      footer={
        o && (
          <button
            type="submit"
            form="confirm-pay"
            disabled={!canPay}
            className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
          >
            {approve.isPending ? t('confirm.paying') : t('confirm.pay', { amount: formatVnd(o.total) })}
          </button>
        )
      }
    >
      {!o || !m ? (
        order.isError || me.isError ? (
          <ErrorState onRetry={() => void Promise.all([order.refetch(), me.refetch()])} />
        ) : (
          <SkeletonList rows={3} />
        )
      ) : (
        <form id="confirm-pay" onSubmit={submit} className="flex flex-col gap-4">
          <ul className="flex flex-col gap-2 text-sm">
            <Row icon="🎁">
              <span className="font-medium">{o.items.map((i) => i.name).join(', ')}</span>
              {recipient.data && <span className="text-muted"> → {recipient.data.name}</span>}
            </Row>
            {o.deliverySlot && (
              <Row icon="📍">
                {recipient.data?.address && <span className="text-muted">{recipient.data.address} · </span>}
                {formatShortDate(o.deliverySlot.date, i18n.language, true)}, {o.deliverySlot.from}–{o.deliverySlot.to}
              </Row>
            )}
            {o.card && (
              <Row icon="💌">
                {t(`cardStyle.${o.card.style}`)}
                {firstLine && <span className="text-muted"> · “{firstLine}…”</span>}
              </Row>
            )}
          </ul>

          <dl className="flex flex-col gap-1.5 rounded-xl bg-canvas p-3 text-sm">
            <Line label={t('confirm.subtotal')} amount={o.subtotal} />
            {o.discount > 0 && (
              <Line
                label={t('confirm.vouchers', { count: o.voucherIds.length })}
                amount={-o.discount}
                className="text-success"
              />
            )}
            <Line label={t('confirm.shipping')} amount={o.shipping} />
            <div className="mt-1 flex justify-between border-t border-line pt-2 text-base font-bold">
              <dt>{t('agent.total')}</dt>
              <dd className="tabular-nums">{formatVnd(o.total)}</dd>
            </div>
          </dl>

          <p className="flex justify-between text-sm">
            <span className="text-muted">{t('confirm.paidFrom')}</span>
            <span className="font-medium">
              {t('confirm.demoWallet')} · {formatVnd(m.walletBalance)}
            </span>
          </p>

          {blocked ? (
            <div role="alert" className="flex flex-col gap-1 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger">
              <span className="font-semibold">⛔ {blocked}</span>
              <Link to="/settings" className="font-semibold underline">
                {t('confirm.changeLimit')}
              </Link>
            </div>
          ) : (
            <p className="rounded-xl bg-success-soft px-3 py-2 text-sm font-medium text-success">
              ✓ {t('confirm.withinCap', { cap: formatVnd(m.txnCap) })}
            </p>
          )}

          {!blocked && (
            <div className="flex flex-col items-center gap-2 pt-1">
              <label htmlFor="pin" className="text-sm font-semibold">
                {t('confirm.enterPin')}
              </label>
              <div className="relative">
                <div className="flex gap-2" aria-hidden>
                  {Array.from({ length: PIN_LENGTH }, (_, i) => (
                    <span
                      key={i}
                      className={`grid size-11 place-items-center rounded-xl border text-xl ${
                        i === pin.length ? 'border-brand' : 'border-line'
                      }`}
                    >
                      {i < pin.length ? '•' : ''}
                    </span>
                  ))}
                </div>
                <input
                  ref={pinRef}
                  id="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  maxLength={PIN_LENGTH}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))
                    if (approve.isError) approve.reset()
                  }}
                  className="absolute inset-0 opacity-0"
                />
              </div>
              {errorCode && (
                <p role="alert" className="text-center text-sm text-danger">
                  {t(`confirm.error.${errorCode}`, { defaultValue: t('confirm.error.unknown') })}
                </p>
              )}
              <p className="text-xs text-muted">{t('confirm.demoPin', { pin: demo.pin })}</p>
            </div>
          )}
        </form>
      )}
    </Sheet>
  )
}

function Row({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden>{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  )
}

function Line({ label, amount, className = '' }: { label: string; amount: number; className?: string }) {
  return (
    <div className={`flex justify-between ${className}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatVnd(amount)}</dd>
    </div>
  )
}
