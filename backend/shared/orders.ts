import type {
  DeliverySlot,
  Notification,
  Order,
  OrderStatus,
  PriceLine,
  Product,
  StatusChange,
  UserProfile,
  Voucher,
} from '../../src/shared/contracts'
import { addDays } from '../../src/lib/dates'
import { ConditionFailed, TABLE_NAME, getItem, item, pk, sk, updateItem, type TransactItem } from './db'
import { sendGiftEmail } from './email'
import { HttpError, notFound } from './http'
import { jobPut, type Job } from './jobs'
import { payments } from './payment'
import { acceptDeadline, getPartner, redemptionWrites, settleOrder, vouchersFor, windowsFor } from './partners'
import { checkPin } from './pin'
import * as repo from './repo'
import { findSlot, WINDOWS } from './slots'
import { BASE_SHIPPING, optimizeVouchers, type Cart } from './vouchers'

// Orders (PLAN.md §4.1–4.3, B2.5 + B2.6): one price quote used both when the agent creates a pending order
// (request_approval, B2.4) and again at payment, the order state machine, and the PIN-confirmed approval.
// Money only moves in approveOrder, never inside the agent loop.

// ---------- price quote ----------

export type QuoteItem = { productId: string; quantity?: number }

// Builds the cart from catalog data only: callers supply ids and quantities, never prices
export function cartFromCatalog(items: QuoteItem[], catalog: Product[], group = false): Cart | { unknown: string[] } {
  const unknown = items.filter((i) => !catalog.some((p) => p.id === i.productId)).map((i) => i.productId)
  if (unknown.length || !items.length) return { unknown }
  const lines = items.map((i) => {
    const p = catalog.find((x) => x.id === i.productId)!
    return { p, quantity: i.quantity ?? 1 }
  })
  return {
    items: lines.map(({ p, quantity }) => ({
      productId: p.id,
      name: p.name,
      price: p.price,
      quantity,
      category: p.category,
      merchant: p.merchant,
    })),
    shipping: lines.some(({ p }) => p.deliveryAreas.length > 0) ? BASE_SHIPPING : 0,
    group,
  }
}

export interface Quote {
  lines: PriceLine[]
  subtotal: number
  discount: number
  shipping: number // base shipping + the slot's fee, before the shipping voucher
  total: number
  saved: number
  voucherIds: string[]
}

// Best vouchers for the cart, plus the delivery slot's fee (the evening window costs extra; vouchers don't cover it)
export function quoteOrder(cart: Cart, vouchers: Voucher[], slot: DeliverySlot | undefined, now: Date): Quote {
  const b = optimizeVouchers(cart, vouchers, now)
  const fee = slot?.fee ?? 0
  return {
    lines: fee ? [...b.lines, { label: `Phụ phí khung giờ ${slot!.from}–${slot!.to}`, amount: fee }] : b.lines,
    subtotal: b.subtotal,
    discount: b.discount,
    shipping: b.shipping + fee,
    total: b.total + fee,
    saved: b.saved,
    voucherIds: b.voucherIds,
  }
}

export const priceChanged = () =>
  new HttpError(409, 'price_changed', 'The price changed since this order was created (a voucher expired?)')
export const slotUnavailable = () => new HttpError(409, 'slot_unavailable', 'This delivery slot is no longer available')

// Payment re-derives the price instead of trusting the stored order: same catalog prices, the same vouchers still
// valid now, and a slot that is still offered (tomorrow or later in the user's shifted clock)
export function verifyQuote(
  order: Order,
  catalog: Product[],
  vouchers: Voucher[],
  today: string,
  now: Date,
  windows: { from: string; to: string; fee: number }[] = WINDOWS,
  leadDays = 1,
): void {
  if (order.type === 'transfer') {
    if (!order.transferAmount || order.total !== order.transferAmount || order.items.length) throw priceChanged()
    return
  }
  if (order.deliverySlot && !findSlot(order.deliverySlot.slotId, today, windows, leadDays)) throw slotUnavailable()
  const cart = cartFromCatalog(order.items, catalog)
  if ('unknown' in cart) throw priceChanged()
  const chosen = vouchers.filter((v) => order.voucherIds.includes(v.id))
  const q = quoteOrder(cart, chosen, order.deliverySlot, now)
  const sameVouchers = q.voucherIds.length === order.voucherIds.length
  if (!sameVouchers || q.total !== order.total || q.subtotal !== order.subtotal) throw priceChanged()
}

// ---------- pending order (request_approval, B2.4) ----------

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

export type CapCode = 'over_txn_cap' | 'over_monthly_cap' | 'insufficient_funds'

// The same checks, in the same order, as approveOrder and the ConfirmSheet, so the approval card never says
// "within your limits" for an order the payment would refuse
export function capCheck(
  total: number,
  p: Pick<UserProfile, 'txnCap' | 'monthlyCap' | 'monthSpent' | 'walletBalance'>,
): { withinCap: true } | { withinCap: false; code: CapCode; capReason: string } {
  if (total > p.txnCap)
    return { withinCap: false, code: 'over_txn_cap', capReason: `Vượt hạn mức mỗi lần thanh toán (${vnd(p.txnCap)})` }
  if (p.monthSpent + total > p.monthlyCap)
    return {
      withinCap: false,
      code: 'over_monthly_cap',
      capReason: `Vượt hạn mức tháng (còn ${vnd(Math.max(0, p.monthlyCap - p.monthSpent))} / ${vnd(p.monthlyCap)})`,
    }
  if (total > p.walletBalance)
    return { withinCap: false, code: 'insufficient_funds', capReason: `Số dư ví không đủ (${vnd(p.walletBalance)})` }
  return { withinCap: true }
}

// What makes two approval requests "the same order": items, recipient, slot and card. The model sometimes calls
// request_approval twice (or the user re-sends the slot); the second call returns the first pending order.
export function orderFingerprint(f: {
  items: QuoteItem[]
  recipientId?: string
  slotId?: string
  cardId?: string
  type?: string
  transferAmount?: number
}): string {
  const items = [...f.items]
    .map((i) => `${i.productId}x${i.quantity ?? 1}`)
    .sort()
    .join(',')
  return [f.type ?? 'gift', items, f.recipientId ?? '', f.slotId ?? '', f.cardId ?? '', f.transferAmount ?? ''].join('|')
}

export type StoredOrder = Order & { fingerprint?: string }

export function buildPendingOrder(f: {
  id: string
  cart: Cart
  quote: Quote
  recipientId?: string
  slot?: DeliverySlot
  cardId?: string
  at: string
  shop?: { id: string; name: string; autoFulfil: boolean; printsCards: boolean }
  voucherDiscounts?: Order['voucherDiscounts']
}): StoredOrder {
  return {
    id: f.id,
    type: 'gift',
    ...(f.shop
      ? {
          partnerId: f.shop.id,
          partnerName: f.shop.name,
          autoFulfil: f.shop.autoFulfil,
          printCard: f.cardId && f.shop.printsCards ? true : undefined,
        }
      : {}),
    voucherDiscounts: f.voucherDiscounts,
    recipientId: f.recipientId,
    items: f.cart.items.map(({ productId, name, price, quantity }) => ({ productId, name, price, quantity })),
    voucherIds: f.quote.voucherIds,
    subtotal: f.quote.subtotal,
    discount: f.quote.discount,
    shipping: f.quote.shipping,
    total: f.quote.total,
    status: 'pending_approval',
    statusHistory: [{ status: 'pending_approval', at: f.at }],
    deliverySlot: f.slot,
    cardId: f.cardId,
    createdAt: f.at,
    fingerprint: orderFingerprint({
      items: f.cart.items,
      recipientId: f.recipientId,
      slotId: f.slot?.slotId,
      cardId: f.cardId,
    }),
  }
}

// ---------- state machine ----------

// pending_approval → paid → scheduled (the shop accepted) → out_for_delivery → delivered; e-gifts go paid →
// delivered at once. A failed delivery is rescheduled or refunded; a paid order can be refunded (the shop didn't
// accept in time, or a dispute). Only a pending order can be cancelled.
export const NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  pending_approval: ['paid', 'cancelled'],
  paid: ['scheduled', 'delivered', 'refunded'],
  scheduled: ['out_for_delivery', 'delivered', 'failed', 'refunded'],
  out_for_delivery: ['delivered', 'failed', 'refunded'],
  failed: ['scheduled', 'refunded'],
  delivered: ['refunded'],
  refunded: [],
  cancelled: [],
}

export class InvalidTransition extends Error {}

type StatusFields = Pick<Order, 'status' | 'statusHistory'>

// Applies the changes in order, refusing any step the state machine doesn't allow
export function transition(order: StatusFields, changes: StatusChange[]): StatusFields {
  let { status } = order
  for (const c of changes) {
    if (!NEXT_STATUS[status].includes(c.status)) throw new InvalidTransition(`${status} → ${c.status}`)
    status = c.status
  }
  return { status, statusHistory: [...order.statusHistory, ...changes] }
}

// What paying does to the status: an e-gift code is sent right away; a parcel is booked with the demo courier, or
// waits for its shop to accept it in the partner portal
export function afterPayment(order: Order, at: string): StatusFields {
  if (order.deliverySlot && order.autoFulfil === false) return transition(order, [{ status: 'paid', at }])
  return transition(order, [
    { status: 'paid', at },
    order.deliverySlot
      ? { status: 'scheduled', at }
      : { status: 'delivered', at, note: order.type === 'transfer' ? 'Money and card sent' : 'E-gift code sent' },
  ])
}

// A card + money transfer (PLAN.md §4.9, B4.6): no products or delivery, the amount is the total
export function buildTransferOrder(f: { id: string; recipientId: string; amount: number; cardId?: string; at: string }): StoredOrder {
  return {
    id: f.id,
    type: 'transfer',
    recipientId: f.recipientId,
    items: [],
    transferAmount: f.amount,
    voucherIds: [],
    subtotal: f.amount,
    discount: 0,
    shipping: 0,
    total: f.amount,
    status: 'pending_approval',
    statusHistory: [{ status: 'pending_approval', at: f.at }],
    cardId: f.cardId,
    createdAt: f.at,
    fingerprint: orderFingerprint({ type: 'transfer', items: [], recipientId: f.recipientId, cardId: f.cardId, transferAmount: f.amount }),
  }
}

// When the mock courier leaves and arrives for a slot (like the seed: 09–11 → out 08:10, delivered 10:25), as
// real instants. Slot dates live in the user's shifted clock, so a time-machine jump moves them back by the offset.
export function deliverySchedule(slot: DeliverySlot, timeOffsetDays: number): Record<'out' | 'delivered', string> {
  const local = (minutesFromStart: number) => {
    const start = new Date(`${addDays(slot.date, -timeOffsetDays)}T${slot.from}:00+07:00`).getTime()
    return new Date(start + minutesFromStart * 60_000).toISOString()
  }
  return { out: local(-50), delivered: local(85) }
}

// The status changes that are due by `now` for a booked parcel, stamped with when they happened
export function dueChanges(order: Order, now: Date, timeOffsetDays: number): StatusChange[] {
  if (!order.deliverySlot || order.autoFulfil === false || (order.status !== 'scheduled' && order.status !== 'out_for_delivery'))
    return []
  const t = deliverySchedule(order.deliverySlot, timeOffsetDays)
  const due: StatusChange[] = []
  if (order.status === 'scheduled' && t.out <= now.toISOString()) due.push({ status: 'out_for_delivery', at: t.out })
  if (t.delivered <= now.toISOString()) due.push({ status: 'delivered', at: t.delivered })
  return due
}

// Moves booked parcels along on read (and from the worker, B2.7). The condition on the current status makes
// concurrent readers safe: the loser just re-reads.
export async function advanceOrders(userId: string, orders: Order[], timeOffsetDays: number, now = new Date()) {
  return Promise.all(
    orders.map(async (o) => {
      const due = dueChanges(o, now, timeOffsetDays)
      if (!due.length) return o
      try {
        const moved = await updateItem<Order>(repo.orderKey(userId, o.id), transition(o, due), {
          condition: '#s = :current',
          names: { '#s': 'status' },
          values: { ':current': o.status },
        })
        if (moved.status === 'delivered') await settleOrder(userId, moved)
        return moved
      } catch (err) {
        if (!(err instanceof ConditionFailed)) throw err
        return (await repo.getOrder(userId, o.id)) ?? o
      }
    }),
  )
}

// The worker's job for a booked parcel (B2.7), first due when the courier leaves. The id is fixed per order, so
// it can't be created twice.
export function deliveryJob(order: Order, at: string): Job | undefined {
  if (!order.deliverySlot) return undefined
  return {
    id: `j-deliv-${order.id}`,
    kind: 'delivery_step',
    runAt: deliverySchedule(order.deliverySlot, 0).out,
    payload: { orderId: order.id },
    status: 'pending',
    attempts: 0,
    createdAt: at,
  }
}

// The shop must accept a paid parcel by `acceptBy`, or it's refunded (docs/PARTNERS.md §9.2)
export function acceptJob(orderId: string, runAt: string, at: string): Job {
  return {
    id: `j-accept-${orderId}`,
    kind: 'accept_deadline',
    runAt,
    payload: { orderId },
    status: 'pending',
    attempts: 0,
    createdAt: at,
  }
}

// After the worker advanced a parcel: finished, or due again when it arrives
export function nextDeliveryRun(order: Order | undefined): { done: true } | { runAt: string } {
  if (order?.deliverySlot && (order.status === 'scheduled' || order.status === 'out_for_delivery'))
    return { runAt: deliverySchedule(order.deliverySlot, 0).delivered }
  return { done: true }
}

// ---------- approval + payment ----------

const notPending = () => new HttpError(409, 'not_pending', 'Order is no longer pending')

const ddmm = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`

// The writes that commit together with the debit: the order (only if still pending) and, for a parcel, the
// "delivery booked" inbox item and the worker's delivery job
function paymentWrites(
  userId: string,
  order: Order,
  next: StatusFields,
  who: string | undefined,
  at: string,
  extra: { offers: Voucher[]; stocked: Product[]; acceptBy?: string },
) {
  const writes: TransactItem[] = [
    {
      Update: {
        TableName: TABLE_NAME,
        Key: repo.orderKey(userId, order.id),
        UpdateExpression: `SET #s = :next, statusHistory = :history${extra.acceptBy ? ', acceptBy = :by' : ''}`,
        ConditionExpression: '#s = :pending',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: {
          ':next': next.status,
          ':history': next.statusHistory,
          ':pending': 'pending_approval',
          ...(extra.acceptBy ? { ':by': extra.acceptBy } : {}),
        },
      },
    },
    ...redemptionWrites(userId, order, extra.offers, at),
    // Stock is taken with the payment: it fails (and nothing is paid) if another order took the last one
    ...extra.stocked.map(
      (p): TransactItem => ({
        Update: {
          TableName: TABLE_NAME,
          Key: { pk: pk.catalog, sk: sk('PRODUCT', p.id) },
          UpdateExpression: 'SET stock = stock - :q',
          ConditionExpression: 'stock >= :q',
          ExpressionAttributeValues: { ':q': order.items.find((i) => i.productId === p.id)?.quantity ?? 1 },
        },
      }),
    ),
  ]
  if (order.deliverySlot) {
    const waiting = order.autoFulfil === false
    const n: Notification = {
      id: `n-${order.id}`,
      type: 'delivery',
      title: waiting
        ? `Đã đặt quà${who ? ` cho ${who}` : ''}, chờ ${order.partnerName ?? 'cửa hàng'} xác nhận`
        : `Đã hẹn giao quà${who ? ` cho ${who}` : ''}`,
      body: `${order.items.map((i) => i.name).join(', ')} · ${ddmm(order.deliverySlot.date)}, ${order.deliverySlot.from}–${order.deliverySlot.to}`,
      link: `/orders/${order.id}`,
      read: false,
      createdAt: at,
    }
    writes.push(
      { Put: { TableName: TABLE_NAME, Item: item({ pk: pk.user(userId), sk: sk('NOTIF', n.id) }, 'NOTIF', n, userId) } },
      jobPut(
        userId,
        waiting && extra.acceptBy
          ? { ...acceptJob(order.id, extra.acceptBy, at) }
          : deliveryJob(order, at)!,
      ),
    )
  } else if (order.type === 'transfer') {
    const n: Notification = {
      id: `n-${order.id}`,
      type: 'payment',
      title: `Đã gửi thiệp và ${vnd(order.total)}${who ? ` cho ${who}` : ''}`,
      body: 'Người nhận mở thiệp bằng link để xem lời chúc và số tiền.',
      link: `/orders/${order.id}`,
      read: false,
      createdAt: at,
    }
    writes.push({
      Put: { TableName: TABLE_NAME, Item: item({ pk: pk.user(userId), sk: sk('NOTIF', n.id) }, 'NOTIF', n, userId) },
    })
  }
  return writes
}

// POST /orders/:id/approve. Checks in the same order as the ConfirmSheet and the mock: PIN, still pending, the
// per-payment cap, the monthly cap, the balance, then the re-derived price. The debit, the order's new status
// and the inbox item commit in one transaction, conditioned on the balance we checked the caps against, so a
// concurrent payment makes us start over (re-checking the caps) instead of overspending.
// After payment: the gift email to the recipient, when they have an address (shared/email.ts). The payment has
// already committed, so this only records how the email went.
async function withGiftEmail(userId: string, order: Order, profile: UserProfile, now: Date): Promise<Order> {
  if (!order.recipientId || order.employeeIds?.length) return order
  const recipient = await repo.getRecipient(userId, order.recipientId)
  if (!recipient?.email) return order
  const card = order.cardId ? await repo.getCard(userId, order.cardId) : undefined
  const web = process.env.WEB_URL
  const email = await sendGiftEmail(
    {
      senderName: profile.name,
      recipient,
      order,
      cardUrl: card && web ? `${web}/c/${card.publicSlug}` : undefined,
      lang: profile.language,
    },
    undefined,
    now,
  )
  if (!email) return order
  await updateItem(repo.orderKey(userId, order.id), { email }).catch((err) =>
    console.error(JSON.stringify({ msg: 'saving gift email status failed', error: (err as Error).message })),
  )
  return { ...order, email }
}

export async function approveOrder(
  userId: string,
  orderId: string,
  pin: string,
  loadCatalog: () => Promise<Product[]>,
  now = new Date(),
): Promise<Order> {
  await checkPin(userId, pin, now)
  for (let attempt = 0; attempt < 3; attempt++) {
    const [order, profile, vouchers, catalog] = await Promise.all([
      repo.getOrder(userId, orderId),
      repo.getProfile(userId),
      vouchersFor(userId, now),
      loadCatalog(),
    ])
    if (!order) throw notFound()
    const shop = order.partnerId ? await getPartner(order.partnerId) : undefined
    if (order.partnerId && shop?.status !== 'active')
      throw new HttpError(409, 'shop_unavailable', 'This shop is not taking orders right now')
    if (order.status !== 'pending_approval') throw notPending()
    if (order.type === 'group')
      throw new HttpError(400, 'unsupported_order', 'Group orders are paid from the fund, not the wallet')
    const cap = capCheck(order.total, profile)
    if (!cap.withinCap) throw new HttpError(409, cap.code, cap.capReason)
    verifyQuote(order, catalog, vouchers, profile.today, now, windowsFor(shop), shop?.delivery.leadDays ?? 1)
    // Stock: read fresh (the catalog is cached) and taken in the payment transaction
    const stocked = (
      await Promise.all(order.items.map((i) => getItem<Product>({ pk: pk.catalog, sk: sk('PRODUCT', i.productId) })))
    ).filter((p): p is Product => p?.stock !== undefined)
    for (const p of stocked)
      if (p.stock! < (order.items.find((i) => i.productId === p.id)?.quantity ?? 1))
        throw new HttpError(409, 'out_of_stock', `${p.name} is out of stock`)

    const at = now.toISOString()
    const next = afterPayment(order, at)
    const acceptBy =
      order.deliverySlot && order.autoFulfil === false
        ? acceptDeadline(deliverySchedule(order.deliverySlot, profile.timeOffsetDays).out, now)
        : undefined
    const who = order.recipientId ? (await repo.getRecipient(userId, order.recipientId))?.name : undefined
    try {
      await payments.debit({
        userId,
        amount: order.total,
        kind: order.type === 'transfer' ? 'transfer' : 'gift_payment',
        orderId: order.id,
        note:
          order.type === 'transfer'
            ? `Thiệp + chuyển tiền${who ? ` → ${who}` : ''}`
            : `${order.items.map((i) => i.name).join(', ')}${who ? ` → ${who}` : ''}`,
        expectBalance: profile.walletBalance,
        with: paymentWrites(userId, order, next, who, at, { offers: vouchers, stocked, acceptBy }),
      })
      const paid = { ...order, ...next, acceptBy }
      if (paid.status === 'delivered') await settleOrder(userId, paid, catalog)
      return await withGiftEmail(userId, paid, profile, now)
    } catch (err) {
      if (!(err instanceof ConditionFailed)) throw err
      // The balance or the order changed under us: loop, and the re-read reports which
    }
  }
  throw new HttpError(503, 'busy', 'The wallet is busy, please try again')
}
