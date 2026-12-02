import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useLocation, useParams } from 'react-router-dom'
import { CardRenderer } from '../components/card/CardRenderer'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { ShopStatus } from '../components/orders/ShopStatus'
import { CardStudio } from '../components/sheets/CardStudio'
import { ConfirmSheet } from '../components/sheets/ConfirmSheet'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { ApiFailure, api } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { formatVnd } from '../lib/format'
import { orderTitle } from '../lib/orders'
import { useMe, useOrder, useRecipient } from '../lib/queries'
import { publicCardUrl, shareLink } from '../lib/share'
import type { ApiResponse, OrderStatus } from '../shared/contracts'

const TIMELINE: OrderStatus[] = ['paid', 'scheduled', 'out_for_delivery', 'delivered']

type OrderWithCard = ApiResponse<'GET /orders/:id'>

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold text-muted uppercase">{title}</h2>
      <div className="rounded-[var(--radius-card)] bg-surface p-4 shadow-card">{children}</div>
    </section>
  )
}

// Order detail (DESIGN.md §4.9): status timeline, delivery, price, and the card with "Edit card" until delivery.
export default function OrderDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const order = useOrder(id)
  const me = useMe()
  const recipient = useRecipient(order.data?.recipientId ?? '')
  const [studioOpen, setStudioOpen] = useState(false)
  // The Shop tab's checkout lands here with the payment sheet already open
  const location = useLocation()
  const [payOpen, setPayOpen] = useState(() => (location.state as { pay?: boolean } | null)?.pay === true)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [copied, setCopied] = useState(false)
  const cancel = useMutation({
    mutationFn: () => api('POST /orders/:id/cancel', { params: { id } }),
    onSuccess: (cancelled) => {
      queryClient.setQueryData<OrderWithCard>(['orders', id], (old) => (old ? { ...old, ...cancelled } : cancelled))
      void queryClient.invalidateQueries({ queryKey: ['orders'], exact: true })
      void queryClient.invalidateQueries({ queryKey: ['recipients'] })
      void queryClient.invalidateQueries({ queryKey: ['vouchers'] })
    },
  })

  if (order.isPending)
    return (
      <>
        <PageHeader title={t('orderDetail.title')} />
        <SkeletonList rows={3} />
      </>
    )
  if (order.isError) {
    const notFound = order.error instanceof ApiFailure && order.error.status === 404
    return (
      <>
        <PageHeader title={t('orderDetail.title')} />
        {notFound ? (
          <p className="p-8 text-center text-muted">{t('orderDetail.notFound')}</p>
        ) : (
          <ErrorState onRetry={() => void order.refetch()} />
        )}
      </>
    )
  }

  const o = order.data
  // The steps follow the current delivery attempt: after a failed delivery and a new slot, "out for delivery" starts
  // over instead of staying ticked from the attempt that failed. Payment stays from the start.
  const lastFail = o.statusHistory.findLastIndex((h) => h.status === 'failed')
  const attempt = o.status === 'failed' || lastFail < 0 ? o.statusHistory : o.statusHistory.slice(lastFail + 1)
  const at = (status: OrderStatus) =>
    (status === 'paid' ? o.statusHistory : attempt).findLast((h) => h.status === status)?.at
  const failures = o.statusHistory.filter((h) => h.status === 'failed')
  const when = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'numeric',
    })
  const current = TIMELINE.findLastIndex((s) => at(s))
  const editable = o.card && !['delivered', 'cancelled', 'refunded'].includes(o.status)
  const cardUrl = o.card ? publicCardUrl(o.card.publicSlug) : undefined

  async function share() {
    if (!cardUrl) return
    if ((await shareLink(cardUrl, t('status.shareTitle'))) !== 'copied') return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <>
      <PageHeader title={t('orderDetail.title')} />
      <div className="flex flex-col gap-5 p-4">
        <section className="flex flex-col gap-1 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-lg font-bold">{orderTitle(o, t)}</h1>
            <OrderStatusChip status={o.status} />
          </div>
          {(recipient.data || order.data?.recipientName) && (
            <p className="text-sm text-muted">→ {recipient.data?.name ?? order.data?.recipientName}</p>
          )}
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatVnd(o.total)}</p>
          {o.status === 'pending_approval' && (
            <div className="mt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setPayOpen(true)}
                className="h-11 rounded-full bg-brand font-semibold text-white shadow-raised"
              >
                {t('approval.review')}
              </button>
              {confirmCancel ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate()}
                    className="h-10 flex-1 rounded-full bg-danger text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {cancel.isPending ? t('approval.cancelling') : t('approval.confirmCancel')}
                  </button>
                  <button
                    type="button"
                    disabled={cancel.isPending}
                    onClick={() => setConfirmCancel(false)}
                    className="h-10 rounded-full border border-line px-4 text-sm font-semibold"
                  >
                    {t('settings.cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmCancel(true)}
                  className="tap justify-center rounded-full border border-line text-sm font-semibold text-muted hover:text-danger"
                >
                  {t('approval.cancel')}
                </button>
              )}
            </div>
          )}
        </section>

        <ShopStatus order={o} />

        {o.status === 'cancelled' ? (
          <p className="rounded-[var(--radius-card)] bg-canvas px-4 py-3 text-sm text-muted">
            {t('orderDetail.cancelled')}
          </p>
        ) : (
          o.status !== 'pending_approval' && (
            <Section title={t('orderDetail.timeline')}>
              <ol className="flex flex-col">
                {TIMELINE.map((s, i) => {
                  const time = at(s)
                  const done = i <= current
                  return (
                    <li key={s} className="relative flex gap-3 pb-4 last:pb-0">
                      {i < TIMELINE.length - 1 && (
                        <span
                          className={`absolute top-6 bottom-0 left-[11px] w-0.5 ${i < current ? 'bg-success' : 'bg-line'}`}
                          aria-hidden
                        />
                      )}
                      <span
                        className={`relative grid size-6 shrink-0 place-items-center rounded-full text-xs text-white ${
                          done ? 'bg-success' : 'border-2 border-line bg-surface'
                        } ${i === current ? 'ring-4 ring-success/20' : ''}`}
                      >
                        {done ? '✓' : ''}
                      </span>
                      <span className="flex flex-1 justify-between gap-2 pt-0.5 text-sm">
                        <span className={done ? 'font-medium' : 'text-muted'}>{t(`orders.status.${s}`)}</span>
                        {time && <span className="text-xs text-muted tabular-nums">{when(time)}</span>}
                      </span>
                    </li>
                  )
                })}
              </ol>
              {failures.length > 0 && (
                <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-xs text-danger">
                  {failures.map((f) => (
                    <li key={f.at} className="flex justify-between gap-2">
                      <span>
                        ⚠️ {t('orders.status.failed')}
                        {f.note ? `: ${f.note}` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">{when(f.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )
        )}

        {(o.deliverySlot || o.delivery || recipient.data?.address) && (
          <Section title={t('orderDetail.delivery')}>
            <dl className="flex flex-col gap-2 text-sm">
              {o.delivery && (
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-muted">{t('orderDetail.deliverTo')}</dt>
                  <dd className="text-right">
                    {o.delivery.to === 'sender' ? t('orderDetail.toYou') : o.delivery.name}
                  </dd>
                </div>
              )}
              {(o.delivery?.address ?? recipient.data?.address) && (
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-muted">{t('people.address')}</dt>
                  <dd className="text-right">{o.delivery?.address ?? recipient.data?.address}</dd>
                </div>
              )}
              {o.deliverySlot && (
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-muted">{t('orderDetail.slot')}</dt>
                  <dd className="text-right">
                    {formatShortDate(o.deliverySlot.date, i18n.language, true)}, {o.deliverySlot.from}–
                    {o.deliverySlot.to}
                  </dd>
                </div>
              )}
            </dl>
          </Section>
        )}

        <Section title={t('orderDetail.payment')}>
          <dl className="flex flex-col gap-1.5 text-sm">
            <Line label={t('confirm.subtotal')} amount={o.subtotal} />
            {o.discount > 0 && (
              <Line
                label={t('confirm.vouchers', { count: o.voucherIds.length })}
                amount={-o.discount}
                className="text-success"
              />
            )}
            <Line label={t('confirm.shipping')} amount={o.shipping} />
            <div className="mt-1 flex justify-between border-t border-line pt-2 font-bold">
              <dt>{t('agent.total')}</dt>
              <dd className="tabular-nums">{formatVnd(o.total)}</dd>
            </div>
            {o.status !== 'pending_approval' && o.status !== 'cancelled' && (
              <p className="mt-1 text-xs text-muted">{t('orderDetail.paidWith')}</p>
            )}
          </dl>
        </Section>

        {o.card && (
          <Section title={t('orderDetail.card')}>
            <div className="flex flex-col items-center gap-3">
              <div className="w-[min(70%,260px)]">
                <CardRenderer
                  templateId={o.card.templateId}
                  message={o.card.message}
                  style={o.card.style}
                  fromNames={o.card.fromNames}
                  className="rounded-xl shadow-card"
                />
              </div>
              <div className="flex w-full gap-2">
                {editable && (
                  <button
                    type="button"
                    onClick={() => setStudioOpen(true)}
                    className="min-h-10 flex-1 rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand"
                  >
                    ✏️ {t('card.edit')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void share()}
                  className="min-h-10 flex-1 rounded-full bg-brand px-3 text-sm font-semibold text-white"
                >
                  {copied ? `✓ ${t('status.copied')}` : `💌 ${t('status.shareCard')}`}
                </button>
              </div>
              {!editable && o.status === 'delivered' && (
                <p className="text-xs text-muted">{t('orderDetail.cardLocked')}</p>
              )}
            </div>
          </Section>
        )}

        {o.recipientId && o.status !== 'pending_approval' && o.status !== 'cancelled' && recipient.data && (
          <Section title={t('orderDetail.email')}>
            {o.email?.status === 'sent' ? (
              <p className="text-sm">📧 {t('orderDetail.emailSent', { email: o.email.to })}</p>
            ) : recipient.data.email ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted">
                  {o.email?.status === 'failed' ? t('orderDetail.emailFailed') : t('orderDetail.emailManual')}
                </p>
                <a
                  href={giftMailto(recipient.data.email, me.data?.name ?? '', recipient.data.name, cardUrl, t)}
                  className="flex min-h-10 items-center justify-center rounded-full border border-brand/30 px-3 text-sm font-semibold text-brand"
                >
                  ✉️ {t('orderDetail.emailSend', { email: recipient.data.email })}
                </a>
              </div>
            ) : (
              <p className="text-sm text-muted">
                {t('orderDetail.emailNone', { name: recipient.data.name })}{' '}
                <Link to={`/people/${o.recipientId}`} className="font-semibold text-brand">
                  {t('people.addEmail')}
                </Link>
              </p>
            )}
          </Section>
        )}
      </div>

      {o.card && (
        <CardStudio
          open={studioOpen}
          onClose={() => setStudioOpen(false)}
          title={t('orderDetail.editCardTitle', { name: recipient.data?.name ?? '' })}
          initial={o.card}
          cardId={o.card.id}
          recipientId={o.recipientId}
          onUse={(c) =>
            queryClient.setQueryData<OrderWithCard>(['orders', id], (old) =>
              old?.card ? { ...old, card: { ...old.card, ...c } } : old,
            )
          }
        />
      )}
      {me.data && <ConfirmSheet open={payOpen} onClose={() => setPayOpen(false)} orderId={o.id} />}
    </>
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

// The sender's own mail app, prefilled, when Giftie's email API didn't send it (not set up, or it failed)
function giftMailto(to: string, from: string, name: string, cardUrl: string | undefined, t: TFunction): string {
  const subject = t('orderDetail.mailSubject', { name: from })
  const body = t('orderDetail.mailBody', { name, from, link: cardUrl ?? '' })
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
