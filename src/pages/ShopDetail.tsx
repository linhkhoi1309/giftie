import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { PriceBreakdown } from '../components/chat/PriceBreakdown'
import { ProductThumb, ProductTile } from '../components/shop/ProductTile'
import { Sheet } from '../components/sheets/Sheet'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { ApiFailure, api } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { formatVnd, formatVndShort } from '../lib/format'
import { useMe, useRecipients } from '../lib/queries'
import type { OccasionType, Product, ShopSummary } from '../shared/contracts'

const OCCASIONS: OccasionType[] = ['birthday', 'anniversary', 'wedding', 'women_day', 'teacher_day', 'tet', 'thank_you', 'farewell', 'other']

// One partner shop: what it sells, where and when it delivers, its deals; tapping a product opens the buy sheet
export default function ShopDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const detail = useQuery({ queryKey: ['shop', id], queryFn: () => api('GET /shop/:id', { params: { id } }), enabled: !!id })
  const open = detail.data?.products.find((p) => p.id === params.get('product'))
  const select = (p?: Product) => setParams(p ? { product: p.id } : {}, { replace: true })

  if (detail.isPending)
    return (
      <>
        <PageHeader title={t('shop.title')} />
        <div className="p-4">
          <SkeletonList rows={4} />
        </div>
      </>
    )
  if (detail.isError)
    return (
      <>
        <PageHeader title={t('shop.title')} />
        <ErrorState onRetry={() => void detail.refetch()} />
      </>
    )
  const { shop, products, offers } = detail.data
  return (
    <>
      <PageHeader title={shop.name} />
      <div className="flex flex-col gap-5 p-4">
        <section className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-surface p-4 text-sm shadow-card">
          <p>
            {shop.areas.length
              ? `🚚 ${t('shop.deliversTo', { areas: shop.areas.map((a) => t(`people.areas.${a}`)).join(', ') })}`
              : `🎫 ${t('shop.eGiftOnly')}`}
          </p>
          {shop.areas.length > 0 && <p className="text-muted">🗓️ {t('shop.leadDays', { count: shop.leadDays })}</p>}
          {shop.printsCards && <p className="text-muted">🖨️ {t('shop.printsCardsLong')}</p>}
          {offers.length > 0 && (
            <ul className="mt-1 flex flex-col gap-1.5">
              {offers.map((v) => (
                <li key={v.id} className="rounded-xl border border-dashed border-brand/40 bg-brand-soft px-3 py-2 text-xs">
                  🏷️ <span className="font-semibold">{v.title}</span>
                  {v.minSpend ? ` · ${t('shop.minSpend', { amount: formatVndShort(v.minSpend) })}` : ''}
                  {v.scope.merchant ? '' : ` · ${t('shop.allShops')}`}
                </li>
              ))}
              <li className="text-xs text-muted">{t('shop.dealsAuto')}</li>
            </ul>
          )}
        </section>
        <div className="grid grid-cols-2 gap-3">
          {products.map((p) => (
            <ProductTile key={p.id} product={p} onOpen={() => select(p)} />
          ))}
        </div>
      </div>
      {open && <BuySheet key={open.id} product={open} shop={shop} onClose={() => select(undefined)} />}
    </>
  )
}

function BuySheet({ product, shop, onClose }: { product: Product; shop: ShopSummary; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const me = useMe()
  const recipients = useRecipients()
  const physical = product.deliveryAreas.length > 0
  const [quantity, setQuantity] = useState(1)
  const [pickedPerson, setRecipientId] = useState('')
  const [toMe, setToMe] = useState(false)
  const [address, setAddress] = useState('')
  const [date, setDate] = useState('')
  const [pickedSlot, setSlotId] = useState('')
  const [occasionType, setOccasion] = useState<OccasionType>('birthday')
  const [message, setMessage] = useState('')

  const people = recipients.data ?? []
  const recipientId = pickedPerson || people[0]?.id || ''
  const recipient = people.find((r) => r.id === recipientId)
  const savedAddress = toMe ? me.data?.address : recipient?.address
  const maxQty = Math.min(3, product.stock ?? 3)

  const quote = useQuery({
    queryKey: ['shop', 'quote', product.id, quantity, recipientId, toMe, address, date, pickedSlot],
    queryFn: () =>
      api('POST /shop/quote', {
        body: {
          items: [{ productId: product.id, quantity }],
          recipientId: recipientId || undefined,
          deliverTo: toMe ? 'sender' : 'recipient',
          address: address.trim() || undefined,
          date: date || undefined,
          slotId: pickedSlot || undefined,
        },
      }),
    placeholderData: keepPreviousData,
  })
  // A slot from another date can't be kept
  const slotId = quote.data?.slots.some((s) => s.slotId === pickedSlot) ? pickedSlot : ''

  const checkout = useMutation({
    mutationFn: () =>
      api('POST /shop/checkout', {
        body: {
          items: [{ productId: product.id, quantity }],
          recipientId,
          slotId: slotId || undefined,
          deliverTo: toMe ? 'sender' : 'recipient',
          address: address.trim() || undefined,
          cardMessage: message.trim() || undefined,
          occasionType,
        },
      }),
    onSuccess: ({ orderId }) => {
      void qc.invalidateQueries({ queryKey: ['orders'] })
      navigate(`/orders/${orderId}`, { state: { pay: true } })
    },
  })

  const q = quote.data
  const needAddress = physical && !savedAddress && !address.trim()
  const blocked = product.stock === 0 || !recipientId || (physical && (!slotId || needAddress || q?.deliverable === false))
  const hint = !recipientId
    ? t('shop.pickPerson')
    : needAddress
      ? t('shop.needAddress')
      : physical && q?.deliverable === false
        ? t('shop.notDeliverable', { area: q.area ? t(`people.areas.${q.area}`, { defaultValue: q.area }) : '', areas: q.shopAreas.map((a) => t(`people.areas.${a}`)).join(', ') })
        : physical && !slotId
          ? t('shop.pickSlot')
          : null
  const dates = [...new Set(q?.slots.map((s) => s.date) ?? [])]
  const pill = (on: boolean) =>
    `min-h-9 rounded-full border px-3 text-xs font-semibold ${on ? 'border-brand bg-brand text-white' : 'border-line text-muted'}`
  const label = 'flex flex-col gap-1.5 text-sm font-medium'
  const field = 'h-11 rounded-xl border border-line bg-surface px-3 text-sm font-normal'

  return (
    <Sheet
      open
      onClose={onClose}
      title={product.name}
      footer={
        <div className="flex flex-col gap-2">
          {checkout.error && (
            <p className="text-sm text-danger">{checkout.error instanceof ApiFailure ? checkout.error.body.message : String(checkout.error)}</p>
          )}
          {hint && !checkout.error && <p className="text-center text-xs text-muted">{hint}</p>}
          <button
            type="button"
            disabled={blocked || checkout.isPending || quote.isFetching}
            onClick={() => checkout.mutate()}
            className="h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50"
          >
            {checkout.isPending ? '…' : t('shop.order', { total: q ? formatVnd(q.total) : '' })}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="overflow-hidden rounded-[var(--radius-card)]">
          <ProductThumb product={product} className="h-40" />
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-xl font-bold text-brand tabular-nums">{formatVnd(product.price)}</p>
          <p className="text-xs text-muted">
            {shop.name}
            {product.stock !== undefined && product.stock <= 3 ? ` · ${t('shop.left', { count: product.stock })}` : ''}
          </p>
          <p className="text-sm">{product.description}</p>
        </div>

        {maxQty > 1 && (
          <div className="flex items-center justify-between text-sm font-medium">
            {t('shop.quantity')}
            <span className="flex items-center gap-3">
              <button type="button" aria-label="−" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)} className="size-9 rounded-full border border-line disabled:opacity-40">
                −
              </button>
              <span className="w-4 text-center tabular-nums">{quantity}</span>
              <button type="button" aria-label="+" disabled={quantity >= maxQty} onClick={() => setQuantity(quantity + 1)} className="size-9 rounded-full border border-line disabled:opacity-40">
                +
              </button>
            </span>
          </div>
        )}

        <label className={label}>
          {t('shop.for')}
          {people.length ? (
            <select value={recipientId} onChange={(e) => (setRecipientId(e.target.value), setAddress(''))} className={field}>
              {people.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.kinshipTerm || r.relationship}
                </option>
              ))}
            </select>
          ) : (
            <Link to="/people" className="text-sm font-normal text-brand">
              + {t('shop.addPerson')}
            </Link>
          )}
        </label>

        {physical && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted" role="group" aria-label={t('slots.deliverTo')}>
              {t('slots.deliverTo')}
              <button type="button" aria-pressed={!toMe} onClick={() => (setToMe(false), setAddress(''))} className={pill(!toMe)}>
                🎁 {t('slots.toRecipient')}
              </button>
              <button type="button" aria-pressed={toMe} onClick={() => (setToMe(true), setAddress(''))} className={pill(toMe)}>
                🙋 {t('slots.toMe')}
              </button>
            </div>
            {savedAddress && !address ? (
              <p className="flex items-start justify-between gap-2 text-sm">
                <span>📍 {savedAddress}</span>
                <button type="button" onClick={() => setAddress(savedAddress)} className="shrink-0 text-xs font-semibold text-brand">
                  {t('shop.change')}
                </button>
              </p>
            ) : (
              <label className={label}>
                {t('shop.address')}
                <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} placeholder={t('shop.addressHint')} className={field} />
              </label>
            )}
            <label className={label}>
              {t('shop.date')}
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            </label>
            {dates.map((d) => (
              <div key={d} className="flex flex-col gap-2">
                <p className="text-xs font-medium text-muted uppercase">{formatShortDate(d, i18n.language, true)}</p>
                <div className="grid grid-cols-3 gap-2">
                  {q!.slots
                    .filter((s) => s.date === d)
                    .map((s) => (
                      <button
                        key={s.slotId}
                        type="button"
                        aria-pressed={slotId === s.slotId}
                        onClick={() => setSlotId(s.slotId)}
                        className={`flex min-h-12 flex-col items-center justify-center rounded-xl border text-sm font-medium ${
                          slotId === s.slotId ? 'border-brand bg-brand text-white' : 'border-line'
                        }`}
                      >
                        {s.from}–{s.to}
                        <span className="text-[11px] opacity-80">{s.fee ? `+${formatVndShort(s.fee)}` : t('slots.free')}</span>
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label className={label}>
            💌 {t('shop.card')}
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder={t('shop.cardHint')}
              className="rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal"
            />
          </label>
          {message.trim() && (
            <select value={occasionType} onChange={(e) => setOccasion(e.target.value as OccasionType)} className={field} aria-label={t('shop.occasion')}>
              {OCCASIONS.map((o) => (
                <option key={o} value={o}>
                  {t(`occasionType.${o}`)}
                </option>
              ))}
            </select>
          )}
          {shop.printsCards && physical && <p className="text-xs text-muted">🖨️ {t('shop.printsCardsLong')}</p>}
        </div>

        {q && <PriceBreakdown lines={q.lines} total={q.total} saved={q.saved} />}
      </div>
    </Sheet>
  )
}
