import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { OrderStatusChip } from '../components/orders/OrderStatusChip'
import { ErrorState, SkeletonList } from '../components/shell/States'
import { NewOrderAlert } from '../components/web/NewOrderAlert'
import { ErrorLine } from '../components/web/ErrorLine'
import { RefundPanel } from '../components/web/RefundPanel'
import { Button, Card, ConfirmPanel, Field, Input, Pager, Pill, SearchBox, Select, Table, Tile, WebBody, WebHeader, td, th, usePaged } from '../components/web/Web'
import { api } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { formatRelative, formatVnd, formatVndShort } from '../lib/format'
import {
  useAct,
  usePartnerMe,
  usePartnerMembers,
  usePartnerOrders,
  usePartnerPayouts,
  usePartnerProducts,
  usePartnerRedemptions,
  usePartnerSettings,
  usePartnerVouchers,
  useWaitingOrders,
} from '../lib/partnerQueries'
import { useMe } from '../lib/queries'
import { refundLeft } from '../lib/refund'
import type {
  DeliveryWindow,
  OfferInput,
  Partner,
  Product,
  ProductCategory,
  ProductInput,
  ShopOrder,
  Voucher,
} from '../shared/contracts'

const CATEGORIES: ProductCategory[] = ['flowers', 'cakes', 'tea_coffee', 'plants', 'cosmetics', 'gadgets', 'experiences', 'egift', 'fashion', 'toys']
const AREAS = ['HCM', 'HN', 'DN']
// Giftie's commission when the shop has no rate of its own (backend/shared/partners.ts COMMISSION_BY_CATEGORY)
const CATEGORY_COMMISSION: Partial<Record<ProductCategory, number>> = { egift: 8, experiences: 15 }
type Tab = 'overview' | 'orders' | 'products' | 'vouchers' | 'delivery' | 'payouts' | 'team'


// Shop partner portal (docs/PARTNERS.md §3), a desktop web page for shop owners and staff: their orders to
// accept and deliver, products and vouchers (reviewed by Giftie), delivery settings, payouts and team.
export default function PartnerPage() {
  const { t } = useTranslation()
  const me = useMe()
  const isShop = !!me.data?.partner
  const overview = usePartnerMe(isShop)
  const [tab, setTab] = useState<Tab>('overview')
  const o = overview.data
  const { waiting } = useWaitingOrders()
  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: 'overview', label: t('partner.tabs.overview') },
    { id: 'orders', label: t('partner.tabs.orders'), badge: waiting.length || undefined },
    { id: 'products', label: t('partner.tabs.products') },
    { id: 'vouchers', label: t('partner.tabs.vouchers') },
    { id: 'delivery', label: t('partner.tabs.delivery') },
    { id: 'payouts', label: t('partner.tabs.payouts') },
    { id: 'team', label: t('partner.tabs.team') },
  ]
  const header = (
    <WebHeader
      title={o ? `${o.partner.name} · ${t('partner.portal')}` : t('partner.portal')}
      subtitle={o && t(`partner.role.${o.role}`)}
      tabs={o ? tabs : undefined}
      tab={tab}
      onTab={(id) => setTab(id as Tab)}
      backLabel={t('admin.backToApp')}
    />
  )
  if (me.isPending || (isShop && overview.isPending))
    return (
      <>
        {header}
        <WebBody>
          <SkeletonList rows={6} />
        </WebBody>
      </>
    )
  if (!isShop)
    return (
      <>
        {header}
        <WebBody>
          <p className="rounded-2xl bg-surface p-10 text-center text-muted shadow-card">🏪 {t('partner.notShop')}</p>
        </WebBody>
      </>
    )
  if (overview.isError || !o)
    return (
      <>
        {header}
        <WebBody>
          <ErrorState onRetry={() => void overview.refetch()} />
        </WebBody>
      </>
    )
  const owner = o.role === 'owner'
  return (
    <>
      {header}
      <WebBody>
        {o.partner.status === 'suspended' && (
          <p className="rounded-2xl bg-danger-soft p-4 text-sm text-danger">⛔ {t('partner.suspended')}</p>
        )}
        <NewOrderAlert onOpen={() => setTab('orders')} />
        {tab === 'overview' && <Overview o={o} onTab={setTab} />}
        {tab === 'orders' && <Orders />}
        {tab === 'products' && <Products shop={o.partner} />}
        {tab === 'vouchers' && <Vouchers />}
        {tab === 'delivery' && <Delivery owner={owner} />}
        {tab === 'payouts' && <Payouts owner={owner} />}
        {tab === 'team' && <Team owner={owner} />}
      </WebBody>
    </>
  )
}

// ---------- overview ----------

function Overview({ o, onTab }: { o: NonNullable<ReturnType<typeof usePartnerMe>['data']>; onTab: (t: Tab) => void }) {
  const { t } = useTranslation()
  const s = o.stats
  const warn = s.acceptRate < 70 ? 'review' : s.acceptRate < 80 ? 'rank' : s.acceptRate < 90 ? 'warn' : undefined
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Tile label={t('partner.stats.waiting')} value={s.waiting} sub={t('partner.stats.waitingSub')} />
        <Tile label={t('partner.stats.orders30d')} value={s.orders30d} />
        <Tile label={t('partner.stats.acceptRate')} value={`${s.acceptRate}%`} sub={t('partner.stats.acceptSub')} />
        <Tile label={t('partner.stats.onTime')} value={`${s.onTimeRate}%`} sub={t('partner.stats.onTimeSub')} />
        <Tile label={t('partner.stats.failed7d')} value={s.failed7d} />
        <Tile label={t('partner.stats.sales30d')} value={formatVndShort(s.sales30d)} sub={t('partner.stats.salesSub')} />
      </div>
      {warn && <p className="rounded-2xl bg-warning-soft p-4 text-sm text-warning">⚠️ {t(`partner.warn.${warn}`)}</p>}
      <Card title={t('partner.howItWorks')}>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>{t('partner.how1')}</li>
          <li>{t('partner.how2')}</li>
          <li>{t('partner.how3')}</li>
          <li>{t('partner.how4')}</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button tone="brand" onClick={() => onTab('orders')}>
            📦 {t('partner.tabs.orders')}
          </Button>
          <Button onClick={() => onTab('products')}>🛍️ {t('partner.tabs.products')}</Button>
          <Button onClick={() => onTab('delivery')}>🚚 {t('partner.tabs.delivery')}</Button>
        </div>
        <p className="mt-4 text-xs text-muted">
          {t('partner.commission', { pct: o.partner.commissionPct ?? (CATEGORY_COMMISSION[o.partner.category] ?? 12) })} ·{' '}
          {o.partner.autoFulfil ? t('partner.autoOn') : t('partner.autoOff')}
        </p>
      </Card>
    </>
  )
}

// ---------- orders ----------

const FILTERS: Record<string, ShopOrder['status'][]> = {
  new: ['paid'],
  active: ['scheduled', 'out_for_delivery'],
  done: ['delivered'],
  problems: ['failed', 'refunded'],
}

function Orders() {
  const { t, i18n } = useTranslation()
  const orders = usePartnerOrders()
  const [filter, setFilter] = useState<keyof typeof FILTERS>('new')
  if (orders.isPending) return <SkeletonList rows={5} />
  if (orders.isError) return <ErrorState onRetry={() => void orders.refetch()} />
  const shown = orders.data.filter((o) => FILTERS[filter].includes(o.status))
  return (
    <Card
      title={t('partner.tabs.orders')}
      actions={
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(FILTERS).map((f) => (
            <Button key={f} tone={filter === f ? 'brand' : 'plain'} onClick={() => setFilter(f as keyof typeof FILTERS)}>
              {t(`partner.filter.${f}`)} ({orders.data.filter((o) => FILTERS[f].includes(o.status)).length})
            </Button>
          ))}
        </div>
      }
    >
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">{t('partner.noOrders')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {shown.map((o) => (
            <OrderRow key={`${o.owner}-${o.id}`} o={o} lang={i18n.language} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function OrderRow({ o, lang }: { o: ShopOrder; lang: string }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState<'failed' | 'reject' | 'delivered' | null>(null)
  const [refunding, setRefunding] = useState(false)
  const act = useAct(
    (a: { action: string; reason?: string; note?: string; amount?: number }) =>
      api('POST /partner/orders/:owner/:id/:action', {
        params: { owner: o.owner, id: o.id, action: a.action },
        body: { reason: a.reason, note: a.note, amount: a.amount },
      }),
    'partner',
  )
  const run = (action: string, extra: { reason?: string; note?: string } = {}) =>
    act.mutate({ action, ...extra }, { onSuccess: () => (setAsking(null), setReason('')) })
  const slot = o.deliverySlot
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <OrderStatusChip status={o.status} />
        <span className="font-semibold">{o.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)).join(', ') || '—'}</span>
        {/* What the customer paid (the refund limit); the list price beside it when vouchers changed it (U3) */}
        <span className="text-sm text-muted tabular-nums">
          {t('partner.paid', { amount: formatVnd(o.total) })}
          {o.total !== o.subtotal && ` · ${t('partner.listPrice', { amount: formatVnd(o.subtotal) })}`}
        </span>
        <span className="ml-auto text-xs text-muted">
          {formatRelative(o.createdAt, lang)} · #{o.id.slice(-6)}
        </span>
      </div>
      <div className="grid gap-1 text-sm md:grid-cols-3">
        <span>
          🎁 {o.recipientName ?? '—'}
          {o.delivery?.to === 'sender' && <span className="text-muted"> ({t('partner.handOver')})</span>}
        </span>
        <span>📍 {o.delivery?.address ?? t('partner.eGift')}</span>
        <span>
          🕘{' '}
          {slot ? `${formatShortDate(slot.date, lang, true)}, ${slot.from}–${slot.to}` : t('partner.noSlot')}
          {o.status === 'paid' && o.acceptBy && (
            <strong className="ml-1 text-warning">· {t('partner.acceptBy', { when: formatRelative(o.acceptBy, lang) })}</strong>
          )}
        </span>
      </div>
      {o.card && (
        <p className="rounded-xl bg-canvas px-3 py-2 text-sm">
          💌 <span className="whitespace-pre-line">{o.card.message}</span>
          {o.printCard && (
            <span className="ml-2 text-xs font-semibold text-brand">
              🖨️ {o.cardPrintedAt ? t('partner.printed') : t('partner.toPrint')}
            </span>
          )}
        </p>
      )}
      {o.failReason && <p className="text-sm text-danger">⚠️ {o.failReason}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {o.status === 'paid' && (
          <>
            <Button tone="brand" disabled={act.isPending} onClick={() => run('accept')}>
              ✓ {t('partner.act.accept')}
            </Button>
            <Button tone="danger" onClick={() => setAsking('reject')}>
              {t('partner.act.reject')}
            </Button>
          </>
        )}
        {o.status === 'scheduled' && (
          <Button tone="brand" disabled={act.isPending} onClick={() => run('out')}>
            🚚 {t('partner.act.out')}
          </Button>
        )}
        {(o.status === 'scheduled' || o.status === 'out_for_delivery') && (
          <>
            <Button tone={o.status === 'out_for_delivery' ? 'brand' : 'plain'} onClick={() => setAsking('delivered')}>
              ✅ {t('partner.act.delivered')}
            </Button>
            <Button tone="danger" onClick={() => setAsking('failed')}>
              {t('partner.act.failed')}
            </Button>
          </>
        )}
        {o.settled && refundLeft(o) > 0 && !asking && !refunding && (
          <Button tone="danger" onClick={() => setRefunding(true)}>
            ↩ {t('partner.act.refund')}
          </Button>
        )}
        {o.card && o.printCard && (
          <Button
            onClick={() => {
              window.open(`/c/${o.card!.publicSlug}/print`, '_blank', 'noopener')
              if (!o.cardPrintedAt) run('printed')
            }}
          >
            🖨️ {t('partner.act.print')}
          </Button>
        )}
      </div>
      {asking && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            run(asking, asking === 'delivered' ? { note: reason } : { reason })
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder={t(`partner.ask.${asking}`)}
            className="max-w-md"
            required={asking !== 'delivered'}
          />
          <Button type="submit" tone={asking === 'delivered' ? 'brand' : 'danger'} disabled={act.isPending}>
            {t(`partner.act.${asking}`)}
          </Button>
          <Button tone="ghost" onClick={() => setAsking(null)}>
            {t('settings.cancel')}
          </Button>
        </form>
      )}
      {refunding && (
        <RefundPanel
          order={o}
          canChoosePayer={false}
          busy={act.isPending}
          onConfirm={(r) => act.mutate({ action: 'refund', reason: r.reason, amount: r.amount }, { onSuccess: () => setRefunding(false) })}
          onCancel={() => setRefunding(false)}
        />
      )}
      {(o.refundedAmount ?? 0) > 0 && (
        <p className="text-xs text-muted">
          ↩ {t('partner.refunded', { amount: formatVnd(o.refundedAmount!), shop: formatVnd(o.refundedByShop ?? 0) })}
        </p>
      )}
      <ErrorLine err={act.error} />
    </li>
  )
}

// ---------- products ----------

const blankProduct = (shop: Partner): ProductInput => ({
  name: '',
  category: shop.category,
  description: '',
  price: 300_000,
  tags: [],
  deliveryAreas: shop.delivery.areas,
  stock: null,
})

function Products({ shop }: { shop: Partner }) {
  const { t } = useTranslation()
  const products = usePartnerProducts()
  const [editing, setEditing] = useState<{ id?: string; input: ProductInput } | null>(null)
  const save = useAct(
    (e: { id?: string; input: ProductInput }) =>
      e.id ? api('PATCH /partner/products/:id', { params: { id: e.id }, body: e.input }) : api('POST /partner/products', { body: e.input }),
    'partner',
  )
  const act = useAct(
    (a: { id: string; action: 'submit' | 'pause' | 'resume' }) => api('PATCH /partner/products/:id', { params: { id: a.id }, body: { action: a.action } }),
    'partner',
  )
  const paged = usePaged(products.data ?? [], (p) => [p.name, p.category, ...p.tags])
  if (products.isPending) return <SkeletonList rows={5} />
  if (products.isError) return <ErrorState onRetry={() => void products.refetch()} />
  return (
    <>
      {editing && (
        <ProductForm
          shop={shop}
          value={editing.input}
          isNew={!editing.id}
          saving={save.isPending}
          error={save.error}
          onCancel={() => setEditing(null)}
          onSave={(input) => save.mutate({ id: editing.id, input }, { onSuccess: () => setEditing(null) })}
        />
      )}
      <Card
        title={t('partner.productsTitle', { count: products.data.length })}
        actions={
          <>
            <SearchBox value={paged.query} onChange={paged.setQuery} placeholder={t('partner.searchProducts')} />
            <Button tone="brand" onClick={() => setEditing({ input: blankProduct(shop) })}>
              + {t('partner.newProduct')}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-xs text-muted">{t('partner.reviewNote')}</p>
        <Table
          head={
            <>
              <th className={th}>{t('partner.col.product')}</th>
              <th className={`${th} text-right`}>{t('partner.col.price')}</th>
              <th className={`${th} text-right`}>{t('partner.col.stock')}</th>
              <th className={th}>{t('partner.col.areas')}</th>
              <th className={th}>{t('partner.col.status')}</th>
              <th className={th} />
            </>
          }
        >
          {paged.rows.map((p) => (
            <tr key={p.id} className="hover:bg-canvas">
              <td className={td}>
                <span className="font-medium">{p.name}</span>
                <span className="block text-xs text-muted">{t(`categories.${p.category}`, { defaultValue: p.category })}</span>
                {p.pending && <span className="block text-xs text-warning">✎ {t('partner.editPending')}</span>}
                {p.reviewNote && <span className="block text-xs text-danger">✗ {p.reviewNote}</span>}
              </td>
              <td className={`${td} text-right tabular-nums`}>{formatVnd(p.price)}</td>
              <td className={`${td} text-right tabular-nums`}>{p.stock ?? '∞'}</td>
              <td className={`${td} text-xs`}>{p.deliveryAreas.join(', ') || t('partner.eGift')}</td>
              <td className={td}>
                <Pill status={p.status ?? 'active'} label={t(`partner.status.${p.status ?? 'active'}`)} />
              </td>
              <td className={`${td} text-right whitespace-nowrap`}>
                <Button tone="ghost" onClick={() => setEditing({ id: p.id, input: toInput(p) })}>
                  {t('people.edit')}
                </Button>
                {p.status === 'active' && (
                  <Button tone="ghost" onClick={() => act.mutate({ id: p.id, action: 'pause' })}>
                    {t('partner.act.pause')}
                  </Button>
                )}
                {p.status === 'paused' && (
                  <Button tone="ghost" onClick={() => act.mutate({ id: p.id, action: 'resume' })}>
                    {t('partner.act.resume')}
                  </Button>
                )}
                {(p.status === 'draft' || p.status === 'rejected') && (
                  <Button tone="ghost" onClick={() => act.mutate({ id: p.id, action: 'submit' })}>
                    {t('partner.act.submit')}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
        <Pager {...paged} />
        <ErrorLine err={act.error} />
      </Card>
    </>
  )
}

const toInput = (p: Product): ProductInput => {
  const live = { ...p, ...p.pending }
  return {
    name: live.name,
    category: live.category,
    description: live.description,
    price: live.price,
    imageUrl: live.imageUrl,
    tags: live.tags,
    deliveryAreas: live.deliveryAreas,
    stock: p.stock ?? null,
  }
}

function ProductForm(props: {
  shop: Partner
  value: ProductInput
  isNew: boolean
  saving: boolean
  error: unknown
  onCancel: () => void
  onSave: (v: ProductInput) => void
}) {
  const { t } = useTranslation()
  const [v, setV] = useState(props.value)
  const set = <K extends keyof ProductInput>(k: K, x: ProductInput[K]) => setV((old) => ({ ...old, [k]: x }))
  return (
    <Card title={props.isNew ? t('partner.newProduct') : t('partner.editProduct')}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          props.onSave(v)
        }}
        className="grid gap-4 md:grid-cols-2"
      >
        <Field label={t('partner.f.name')}>
          <Input value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required />
        </Field>
        <Field label={t('partner.f.category')}>
          <Select value={v.category} onChange={(e) => set('category', e.target.value as ProductCategory)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`, { defaultValue: c })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('partner.f.price')}>
          <Input type="number" min={10_000} step={1_000} value={v.price} onChange={(e) => set('price', Number(e.target.value))} required />
        </Field>
        <Field label={t('partner.f.stock')} hint={t('partner.f.stockHint')}>
          <Input
            type="number"
            min={0}
            value={v.stock ?? ''}
            onChange={(e) => set('stock', e.target.value === '' ? null : Number(e.target.value))}
          />
        </Field>
        <Field label={t('partner.f.description')} className="md:col-span-2">
          <textarea
            value={v.description}
            onChange={(e) => set('description', e.target.value)}
            maxLength={600}
            rows={3}
            required
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm"
          />
        </Field>
        <Field label={t('partner.f.tags')} hint={t('partner.f.tagsHint')}>
          <Input
            value={v.tags.join(', ')}
            onChange={(e) =>
              set(
                'tags',
                e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              )
            }
          />
        </Field>
        <Field label={t('partner.f.areas')} hint={t('partner.f.areasHint')}>
          <div className="flex flex-wrap gap-3 py-2">
            {props.shop.delivery.areas.map((a) => (
              <label key={a} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={v.deliveryAreas.includes(a)}
                  onChange={(e) => set('deliveryAreas', e.target.checked ? [...v.deliveryAreas, a] : v.deliveryAreas.filter((x) => x !== a))}
                />
                {t(`people.areas.${a}`, { defaultValue: a })}
              </label>
            ))}
            {!props.shop.delivery.areas.length && <span className="text-xs text-muted">{t('partner.eGift')}</span>}
          </div>
        </Field>
        <Field label={t('partner.f.image')} className="md:col-span-2">
          <Input value={v.imageUrl ?? ''} onChange={(e) => set('imageUrl', e.target.value)} placeholder="https://…" />
        </Field>
        <div className="flex items-center gap-2 md:col-span-2">
          <Button type="submit" tone="brand" disabled={props.saving}>
            {props.isNew ? t('partner.sendReview') : t('partner.saveProduct')}
          </Button>
          <Button tone="ghost" onClick={props.onCancel}>
            {t('settings.cancel')}
          </Button>
        </div>
        <div className="md:col-span-2">
          <ErrorLine err={props.error} />
        </div>
      </form>
    </Card>
  )
}

// ---------- vouchers + redemptions ----------

const in30 = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
const blankOffer = (): OfferInput => ({
  code: '',
  title: '',
  type: 'percent',
  value: 10,
  minSpend: 0,
  stackable: true,
  expiresAt: in30(),
  perUserLimit: 1,
})

export function OfferForm(props: { value: OfferInput; isNew: boolean; saving: boolean; error: unknown; onCancel: () => void; onSave: (v: OfferInput) => void }) {
  const { t } = useTranslation()
  const [v, setV] = useState(props.value)
  const set = <K extends keyof OfferInput>(k: K, x: OfferInput[K]) => setV((old) => ({ ...old, [k]: x }))
  const num = (k: keyof OfferInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(k, (e.target.value === '' ? undefined : Number(e.target.value)) as never)
  return (
    <Card title={props.isNew ? t('partner.newVoucher') : t('partner.editVoucher')}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          props.onSave({ ...v, expiresAt: new Date(`${v.expiresAt.slice(0, 10)}T23:59:00+07:00`).toISOString() })
        }}
        className="grid gap-4 md:grid-cols-3"
      >
        <Field label={t('partner.f.code')}>
          <Input value={v.code} onChange={(e) => set('code', e.target.value.toUpperCase())} maxLength={20} required />
        </Field>
        <Field label={t('partner.f.title')} className="md:col-span-2">
          <Input value={v.title} onChange={(e) => set('title', e.target.value)} maxLength={80} required />
        </Field>
        <Field label={t('partner.f.type')}>
          <Select value={v.type} onChange={(e) => set('type', e.target.value as OfferInput['type'])}>
            <option value="percent">{t('partner.type.percent')}</option>
            <option value="fixed">{t('partner.type.fixed')}</option>
            <option value="free_ship">{t('partner.type.free_ship')}</option>
          </Select>
        </Field>
        <Field label={v.type === 'percent' ? t('partner.f.percent') : t('partner.f.amount')}>
          <Input type="number" min={1} value={v.value} onChange={num('value')} required />
        </Field>
        <Field label={t('partner.f.maxDiscount')}>
          <Input type="number" min={1000} value={v.maxDiscount ?? ''} onChange={num('maxDiscount')} />
        </Field>
        <Field label={t('partner.f.minSpend')}>
          <Input type="number" min={0} value={v.minSpend} onChange={num('minSpend')} required />
        </Field>
        <Field label={t('partner.f.category')}>
          <Select value={v.category ?? ''} onChange={(e) => set('category', (e.target.value || undefined) as ProductCategory | undefined)}>
            <option value="">{t('partner.allCategories')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`, { defaultValue: c })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('partner.f.expires')}>
          <Input type="date" value={v.expiresAt.slice(0, 10)} onChange={(e) => set('expiresAt', e.target.value)} required />
        </Field>
        <Field label={t('partner.f.budget')} hint={t('partner.f.budgetHint')}>
          <Input type="number" min={10_000} value={v.budget ?? ''} onChange={num('budget')} />
        </Field>
        <Field label={t('partner.f.usageCap')}>
          <Input type="number" min={1} value={v.usageCap ?? ''} onChange={num('usageCap')} />
        </Field>
        <Field label={t('partner.f.perUser')}>
          <Input type="number" min={1} value={v.perUserLimit ?? ''} onChange={num('perUserLimit')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.stackable} onChange={(e) => set('stackable', e.target.checked)} />
          {t('partner.f.stackable')}
        </label>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input type="checkbox" checked={v.codeOnly ?? false} onChange={(e) => set('codeOnly', e.target.checked)} />
          {t('partner.f.codeOnly')}
        </label>
        <div className="flex items-center gap-2 md:col-span-3">
          <Button type="submit" tone="brand" disabled={props.saving}>
            {t('partner.saveVoucher')}
          </Button>
          <Button tone="ghost" onClick={props.onCancel}>
            {t('settings.cancel')}
          </Button>
        </div>
        <div className="md:col-span-3">
          <ErrorLine err={props.error} />
        </div>
      </form>
    </Card>
  )
}

export const offerToInput = (o: Voucher): OfferInput => ({
  code: o.code,
  title: o.title,
  type: o.type,
  value: o.value,
  maxDiscount: o.maxDiscount,
  minSpend: o.minSpend,
  category: o.scope.category,
  stackable: o.stackable,
  startsAt: o.startsAt,
  expiresAt: o.expiresAt,
  budget: o.budget,
  usageCap: o.usageCap,
  perUserLimit: o.perUserLimit,
  codeOnly: o.codeOnly,
})

export function OfferRows({ offers, onEdit, onStatus }: { offers: Voucher[]; onEdit: (o: Voucher) => void; onStatus: (o: Voucher, a: string) => void }) {
  const { t, i18n } = useTranslation()
  // "1/1/2027" like the rest of the app (U6); the voucher ends at 23:59 Vietnam time that day
  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  return (
    <Table
      head={
        <>
          <th className={th}>{t('partner.col.voucher')}</th>
          <th className={th}>{t('partner.col.terms')}</th>
          <th className={`${th} text-right`}>{t('partner.col.used')}</th>
          <th className={`${th} text-right`}>{t('partner.col.given')}</th>
          <th className={th}>{t('partner.col.status')}</th>
          <th className={th} />
        </>
      }
    >
      {offers.map((o) => {
        const expired = o.expiresAt < new Date().toISOString()
        const status = expired ? 'expired' : (o.status ?? 'active')
        return (
          <tr key={o.id} className="hover:bg-canvas">
            <td className={td}>
              <span className="font-mono font-semibold">{o.code}</span>
              {o.codeOnly && <span className="ml-1 text-xs text-muted">🎟️</span>}
              <span className="block text-xs text-muted">{o.title}</span>
              {o.reviewNote && <span className="block text-xs text-danger">✗ {o.reviewNote}</span>}
            </td>
            <td className={`${td} text-xs`}>
              {o.type === 'percent' ? `−${o.value}%` : `−${formatVndShort(o.value)}`}
              {o.minSpend ? ` · ${t('partner.from')} ${formatVndShort(o.minSpend)}` : ''} · {t('partner.until')}{' '}
              {day(o.expiresAt)}
            </td>
            <td className={`${td} text-right tabular-nums`}>
              {o.usedCount ?? 0}
              {o.usageCap ? `/${o.usageCap}` : ''}
            </td>
            <td className={`${td} text-right tabular-nums`}>
              {formatVnd(o.discountGiven ?? 0)}
              {o.budget ? <span className="block text-xs text-muted">/ {formatVnd(o.budget)}</span> : null}
            </td>
            <td className={td}>
              <Pill status={status} label={t(`partner.status.${status}`)} />
            </td>
            <td className={`${td} text-right whitespace-nowrap`}>
              <Button tone="ghost" onClick={() => onEdit(o)}>
                {t('people.edit')}
              </Button>
              {status === 'active' && (
                <Button tone="ghost" onClick={() => onStatus(o, 'pause')}>
                  {t('partner.act.pause')}
                </Button>
              )}
              {status === 'paused' && (
                <Button tone="ghost" onClick={() => onStatus(o, 'resume')}>
                  {t('partner.act.resume')}
                </Button>
              )}
              {(status === 'draft' || status === 'rejected') && (
                <Button tone="ghost" onClick={() => onStatus(o, 'submit')}>
                  {t('partner.act.submit')}
                </Button>
              )}
            </td>
          </tr>
        )
      })}
    </Table>
  )
}

function Vouchers() {
  const { t, i18n } = useTranslation()
  const offers = usePartnerVouchers()
  const redemptions = usePartnerRedemptions()
  const [editing, setEditing] = useState<{ id?: string; input: OfferInput } | null>(null)
  const save = useAct(
    (e: { id?: string; input: OfferInput }) =>
      e.id ? api('PATCH /partner/vouchers/:id', { params: { id: e.id }, body: e.input }) : api('POST /partner/vouchers', { body: e.input }),
    'partner',
  )
  const status = useAct(
    (a: { id: string; action: 'submit' | 'pause' | 'resume' }) => api('PATCH /partner/vouchers/:id', { params: { id: a.id }, body: { action: a.action } }),
    'partner',
  )
  if (offers.isPending) return <SkeletonList rows={4} />
  if (offers.isError) return <ErrorState onRetry={() => void offers.refetch()} />
  return (
    <>
      {editing && (
        <OfferForm
          value={editing.input}
          isNew={!editing.id}
          saving={save.isPending}
          error={save.error}
          onCancel={() => setEditing(null)}
          onSave={(input) => save.mutate({ id: editing.id, input }, { onSuccess: () => setEditing(null) })}
        />
      )}
      <Card
        title={t('partner.vouchersTitle')}
        actions={
          <Button tone="brand" onClick={() => setEditing({ input: blankOffer() })}>
            + {t('partner.newVoucher')}
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted">{t('partner.voucherNote')}</p>
        <OfferRows
          offers={offers.data}
          onEdit={(o) => setEditing({ id: o.id, input: offerToInput(o) })}
          onStatus={(o, a) => status.mutate({ id: o.id, action: a as 'submit' | 'pause' | 'resume' })}
        />
        <ErrorLine err={status.error} />
      </Card>
      <Card title={t('partner.redemptions')}>
        {!redemptions.data?.length ? (
          <p className="text-sm text-muted">{t('partner.noRedemptions')}</p>
        ) : (
          <Table
            head={
              <>
                <th className={th}>{t('admin.when')}</th>
                <th className={th}>{t('partner.col.voucher')}</th>
                <th className={th}>{t('admin.order')}</th>
                <th className={`${th} text-right`}>{t('partner.col.given')}</th>
              </>
            }
          >
            {redemptions.data.map((r) => (
              <tr key={r.id}>
                <td className={`${td} text-xs text-muted`}>{formatRelative(r.at, i18n.language)}</td>
                <td className={`${td} font-mono`}>{r.code}</td>
                <td className={`${td} text-xs`}>#{r.orderId.slice(-6)}</td>
                <td className={`${td} text-right tabular-nums`}>{formatVnd(r.discount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  )
}

// ---------- delivery settings ----------

function Delivery({ owner }: { owner: boolean }) {
  const settings = usePartnerSettings()
  if (settings.isPending) return <SkeletonList rows={4} />
  if (settings.isError) return <ErrorState onRetry={() => void settings.refetch()} />
  return <DeliveryForm key={JSON.stringify(settings.data.delivery)} shop={settings.data} owner={owner} />
}

function DeliveryForm({ shop, owner }: { shop: Partner; owner: boolean }) {
  const { t } = useTranslation()
  const [areas, setAreas] = useState(shop.delivery.areas)
  const [windows, setWindows] = useState<DeliveryWindow[]>(shop.delivery.windows)
  const [leadDays, setLeadDays] = useState(shop.delivery.leadDays)
  const [capacity, setCapacity] = useState<number | ''>(shop.delivery.capacityPerWindow ?? '')
  const [printsCards, setPrints] = useState(shop.printsCards)
  const [autoFulfil, setAuto] = useState(shop.autoFulfil)
  const save = useAct(
    () =>
      api('PUT /partner/settings', {
        body: { printsCards, autoFulfil, delivery: { areas, windows, leadDays, ...(capacity ? { capacityPerWindow: capacity } : {}) } },
      }),
    'partner',
  )
  const setWindow = (i: number, w: Partial<DeliveryWindow>) => setWindows((ws) => ws.map((x, j) => (j === i ? { ...x, ...w } : x)))
  return (
    <Card title={t('partner.tabs.delivery')}>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label={t('partner.f.areas')} hint={t('partner.areasHint')}>
          <div className="flex gap-4 py-2">
            {AREAS.map((a) => (
              <label key={a} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  disabled={!owner}
                  checked={areas.includes(a)}
                  onChange={(e) => setAreas(e.target.checked ? [...areas, a] : areas.filter((x) => x !== a))}
                />
                {t(`people.areas.${a}`, { defaultValue: a })}
              </label>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('partner.f.leadDays')} hint={t('partner.f.leadHint')}>
            <Input type="number" min={1} max={14} disabled={!owner} value={leadDays} onChange={(e) => setLeadDays(Number(e.target.value))} />
          </Field>
          <Field label={t('partner.f.capacity')} hint={t('partner.f.capacityHint')}>
            <Input
              type="number"
              min={1}
              disabled={!owner}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value === '' ? '' : Number(e.target.value))}
            />
          </Field>
        </div>
        <div className="md:col-span-2">
          <p className="mb-2 text-sm font-medium">{t('partner.windows')}</p>
          <div className="flex flex-col gap-2">
            {windows.map((w, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input type="time" aria-label={t('partner.windowFrom', { n: i + 1 })} disabled={!owner} value={w.from} onChange={(e) => setWindow(i, { from: e.target.value })} className="w-32" />
                <span>–</span>
                <Input type="time" aria-label={t('partner.windowTo', { n: i + 1 })} disabled={!owner} value={w.to} onChange={(e) => setWindow(i, { to: e.target.value })} className="w-32" />
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  disabled={!owner}
                  value={w.fee}
                  onChange={(e) => setWindow(i, { fee: Number(e.target.value) })}
                  className="w-36"
                  aria-label={t('partner.f.fee')}
                />
                <span className="text-xs text-muted">{t('partner.f.fee')}</span>
                {owner && windows.length > 1 && (
                  <Button tone="ghost" onClick={() => setWindows(windows.filter((_, j) => j !== i))}>
                    ✕
                  </Button>
                )}
              </div>
            ))}
            {owner && windows.length < 6 && (
              <Button tone="ghost" className="self-start" onClick={() => setWindows([...windows, { from: '16:00', to: '18:00', fee: 0 }])}>
                + {t('partner.addWindow')}
              </Button>
            )}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" disabled={!owner} checked={printsCards} onChange={(e) => setPrints(e.target.checked)} />
          🖨️ {t('partner.printsCards')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" disabled={!owner} checked={autoFulfil} onChange={(e) => setAuto(e.target.checked)} />
          🤖 {t('partner.autoFulfil')}
        </label>
      </div>
      {owner ? (
        <div className="mt-5 flex items-center gap-3">
          <Button tone="brand" disabled={save.isPending} onClick={() => save.mutate(undefined)}>
            {t('partner.saveSettings')}
          </Button>
          {save.isSuccess && <span className="text-sm text-success">✓ {t('partner.saved')}</span>}
        </div>
      ) : (
        <p className="mt-4 text-xs text-muted">{t('partner.ownerOnly')}</p>
      )}
      <ErrorLine err={save.error} />
    </Card>
  )
}

// ---------- payouts ----------

function Payouts({ owner }: { owner: boolean }) {
  const { t, i18n } = useTranslation()
  const payouts = usePartnerPayouts()
  const withdraw = useAct(() => api('POST /partner/payouts/withdraw'), 'partner')
  const [confirming, setConfirming] = useState(false)
  if (payouts.isPending) return <SkeletonList rows={4} />
  if (payouts.isError) return <ErrorState onRetry={() => void payouts.refetch()} />
  const p = payouts.data
  return (
    <>
      <div className="grid gap-4 md:grid-cols-4">
        <Tile label={t('partner.available')} value={formatVnd(p.available)} sub={t('partner.availableSub', { total: formatVnd(p.balance) })} />
        <Tile
          label={t('partner.held')}
          value={formatVnd(p.held)}
          sub={
            p.nextRelease
              ? t('partner.heldNext', { days: p.holdDays, date: formatShortDate(p.nextRelease.slice(0, 10), i18n.language) })
              : t('partner.heldSub', { days: p.holdDays })
          }
        />
        <Tile
          label={t('partner.commissionPaid')}
          value={formatVnd(p.ledger.reduce((s, l) => s + (l.commission ?? 0), 0))}
          sub={t('partner.commissionSub')}
        />
        <div className="flex flex-col justify-center gap-1 rounded-2xl bg-surface p-4 shadow-card">
          <Button tone="brand" disabled={!owner || p.available <= 0 || withdraw.isPending || confirming} onClick={() => setConfirming(true)}>
            🏦 {p.available > 0 ? t('partner.withdrawAmount', { amount: formatVnd(p.available) }) : t('partner.withdraw')}
          </Button>
          {!owner && <span className="text-xs text-muted">{t('partner.ownerOnly')}</span>}
        </div>
      </div>
      {/* Moving the whole available balance out: say how much and what stays, then confirm (U4) */}
      {confirming && (
        <ConfirmPanel
          tone="brand"
          message={t('partner.withdrawConfirm', { amount: formatVnd(p.available), held: formatVnd(p.held) })}
          confirmLabel={t('partner.withdrawAmount', { amount: formatVnd(p.available) })}
          busy={withdraw.isPending}
          onConfirm={() => withdraw.mutate(undefined, { onSettled: () => setConfirming(false) })}
          onCancel={() => setConfirming(false)}
        />
      )}
      <ErrorLine err={withdraw.error} />
      <Card title={t('partner.ledger')}>
        {!p.ledger.length ? (
          <p className="text-sm text-muted">{t('partner.noLedger')}</p>
        ) : (
          <Table
            head={
              <>
                <th className={th}>{t('admin.when')}</th>
                <th className={th}>{t('partner.col.kind')}</th>
                <th className={th}>{t('partner.col.note')}</th>
                <th className={`${th} text-right`}>{t('partner.col.commission')}</th>
                <th className={`${th} text-right`}>{t('partner.col.amount')}</th>
                <th className={`${th} text-right`}>{t('partner.col.after')}</th>
              </>
            }
          >
            {p.ledger.map((l) => (
              <tr key={l.id}>
                <td className={`${td} text-xs text-muted`}>{formatRelative(l.createdAt, i18n.language)}</td>
                <td className={td}>{t(`partner.kind.${l.kind}`)}</td>
                <td className={`${td} max-w-[20rem] text-xs`}>
                  <span className="block truncate">{l.note}</span>
                  {l.refundOf !== undefined && (
                    <span className="block text-muted">{t('partner.refundOf', { total: formatVnd(l.refundOf), share: formatVnd(-l.amount) })}</span>
                  )}
                  {l.kind === 'sale' && l.availableAt && Date.parse(l.availableAt) > Date.now() && (
                    <span className="block text-warning">
                      ⏳ {t('partner.heldUntil', { date: formatShortDate(l.availableAt.slice(0, 10), i18n.language) })}
                    </span>
                  )}
                </td>
                <td className={`${td} text-right tabular-nums text-muted`}>{l.commission ? formatVnd(l.commission) : ''}</td>
                <td className={`${td} text-right tabular-nums ${l.amount < 0 ? 'text-danger' : 'text-success'}`}>
                  {l.amount > 0 ? '+' : ''}
                  {formatVnd(l.amount)}
                </td>
                <td className={`${td} text-right tabular-nums`}>{formatVnd(l.balanceAfter)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  )
}

// ---------- team ----------

function Team({ owner }: { owner: boolean }) {
  const { t } = useTranslation()
  const members = usePartnerMembers()
  const [email, setEmail] = useState('')
  const add = useAct((e: string) => api('POST /partner/members', { body: { email: e } }), 'partner')
  const remove = useAct((id: string) => api('DELETE /partner/members/:userId', { params: { userId: id } }), 'partner')
  if (members.isPending) return <SkeletonList rows={3} />
  if (members.isError) return <ErrorState onRetry={() => void members.refetch()} />
  return (
    <Card title={t('partner.tabs.team')}>
      <ul className="mb-4 flex flex-col divide-y divide-line">
        {members.data.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2 text-sm">
            <span className="flex-1">{m.userId}</span>
            <span className="text-xs text-muted">{t(`partner.role.${m.role}`)}</span>
            {owner && m.role !== 'owner' && (
              <Button tone="ghost" onClick={() => remove.mutate(m.userId)}>
                {t('partner.remove')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {owner && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate(email.trim().toLowerCase(), { onSuccess: () => setEmail('') })
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <Field label={t('partner.addStaff')} hint={t('partner.addStaffHint')} className="min-w-64 flex-1">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Button type="submit" tone="brand" disabled={add.isPending}>
            + {t('partner.add')}
          </Button>
        </form>
      )}
      <ErrorLine err={add.error ?? remove.error} />
    </Card>
  )
}
