import type {
  AuditEntry,
  DeliveryWindow,
  Notification,
  Order,
  Partner,
  PartnerLedgerEntry,
  PartnerMember,
  PriceLine,
  Product,
  ProductCategory,
  Redemption,
  ShopOrder,
  Voucher,
} from '../../src/shared/contracts'
import {
  ConditionFailed,
  TABLE_NAME,
  getItem,
  gsi,
  item,
  newId,
  pk,
  queryGsi1,
  queryModel,
  sk,
  strip,
  transact,
  updateItem,
  type TransactItem,
} from './db'
import { HttpError } from './http'
import { payments } from './payment'
import * as repo from './repo'
import { WINDOWS } from './slots'

// Shop partners (docs/PARTNERS.md): each shop sells, runs vouchers and delivers its own orders; Giftie keeps a
// commission and pays the shop's simulated wallet after delivery. Shops and memberships live under pk PARTNERS,
// a shop's wallet ledger and redemptions under PARTNER#<id>, and its order queue is GSI1 SHOP#<id> on the orders.

// ---------- shops ----------

export const partnerKey = (id: string) => ({ pk: pk.partners, sk: sk('PARTNER', id) })
export const memberKey = (userId: string) => ({ pk: pk.partners, sk: sk('MEMBER', userId.toLowerCase()) })

// "Hoa Mộc Lan" → "hoa-moc-lan": a seed shop's id from its merchant name
export const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const listPartners = () => queryModel<Partner>(pk.partners, 'PARTNER')
export const getPartner = (id: string) => getItem<Partner>(partnerKey(id))
export const listMembers = async (partnerId: string) =>
  (await queryModel<PartnerMember>(pk.partners, 'MEMBER')).filter((m) => m.partnerId === partnerId)
export const getMember = (userId: string) => getItem<PartnerMember>(memberKey(userId))

let shopCache: { at: number; partners: Partner[] } | undefined
const CACHE_MS = 60_000

// Shops for the catalog and pricing, cached a minute per container (suspending a shop hides it within a minute)
export async function loadPartners(): Promise<Partner[]> {
  if (!shopCache || Date.now() - shopCache.at > CACHE_MS) shopCache = { at: Date.now(), partners: await listPartners() }
  return shopCache.partners
}
export const forgetPartners = () => (shopCache = undefined)

export const windowsFor = (p: Pick<Partner, 'delivery'> | undefined): DeliveryWindow[] =>
  p?.delivery.windows.length ? p.delivery.windows : WINDOWS

// What users and the agent see of a product: only active products of active shops, delivered only where both the
// product and its shop deliver. A product with no shop (old data) is kept as it is.
export function visibleProducts(products: Product[], partners: Partner[]): Product[] {
  const byId = new Map(partners.map((p) => [p.id, p]))
  return products.flatMap((p) => {
    if (p.status && p.status !== 'active') return []
    if (!p.partnerId) return [p]
    const shop = byId.get(p.partnerId)
    if (!shop || shop.status !== 'active') return []
    return [{ ...p, deliveryAreas: p.deliveryAreas.filter((a) => shop.delivery.areas.includes(a)) }]
  })
}

// The one shop behind a set of products (one shop per order, §9.3), or the names when there are several
export function shopOf(productIds: string[], catalog: Product[]): { partnerId?: string } | { mixed: string[] } {
  const ids = [...new Set(productIds.map((id) => catalog.find((p) => p.id === id)?.partnerId))]
  if (ids.length > 1) {
    const names = [...new Set(productIds.map((id) => catalog.find((p) => p.id === id)?.merchant ?? id))]
    return { mixed: names }
  }
  return { partnerId: ids[0] }
}

export const mixedShops = (names: string[]) =>
  new HttpError(
    400,
    'mixed_shops',
    `These gifts come from different shops (${names.join(', ')}). One order per shop: create one order for each shop.`,
  )

// ---------- commission and settlement (§9.1) ----------

export const COMMISSION_BY_CATEGORY: Partial<Record<ProductCategory, number>> = { egift: 8, experiences: 15 }
export const DEFAULT_COMMISSION = 12

export const commissionPct = (shop: Pick<Partner, 'commissionPct'> | undefined, category: ProductCategory) =>
  shop?.commissionPct ?? COMMISSION_BY_CATEGORY[category] ?? DEFAULT_COMMISSION

// Who pays for each voucher in a price breakdown: a shop's offer is the shop's; Giftie's offers and the user's own
// wallet vouchers (Giftie promotions) are Giftie's
export function voucherDiscounts(lines: PriceLine[], vouchers: Voucher[]): NonNullable<Order['voucherDiscounts']> {
  return lines.flatMap((l) => {
    const v = l.voucherId ? vouchers.find((x) => x.id === l.voucherId) : undefined
    if (!v) return []
    return [{ voucherId: v.id, amount: -l.amount, funder: v.owner === 'partner' ? 'shop' : 'giftie', free_ship: v.type === 'free_ship' }]
  })
}

// What the shop earns from a paid order: commission on the items after the shop's own voucher (Giftie's vouchers
// don't lower it), delivery fees passed through. user paid + Giftie-funded discounts = shop net + commission.
export function settlement(
  order: Pick<Order, 'subtotal' | 'shipping' | 'voucherDiscounts' | 'items'>,
  shop: Pick<Partner, 'commissionPct'> | undefined,
  category: ProductCategory,
): { base: number; commission: number; shopNet: number; giftieCost: number } {
  const ds = order.voucherDiscounts ?? []
  const shopStore = ds.filter((d) => d.funder === 'shop' && !d.free_ship).reduce((s, d) => s + d.amount, 0)
  const shopShip = ds.filter((d) => d.funder === 'shop' && d.free_ship).reduce((s, d) => s + d.amount, 0)
  const giftieCost = ds.filter((d) => d.funder === 'giftie').reduce((s, d) => s + d.amount, 0)
  const base = order.subtotal - shopStore
  const commission = Math.round((base * commissionPct(shop, category)) / 100)
  return { base, commission, shopNet: base - commission + order.shipping - shopShip, giftieCost }
}

// One movement on a shop's simulated wallet, with optimistic locking like the user wallet (payment.ts)
async function shopWallet(
  partnerId: string,
  entry: Omit<PartnerLedgerEntry, 'id' | 'balanceAfter' | 'createdAt'>,
  also: TransactItem[] = [],
): Promise<PartnerLedgerEntry> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const shop = await getPartner(partnerId)
    if (!shop) throw new HttpError(404, 'not_found', 'No such shop')
    const full: PartnerLedgerEntry = {
      ...entry,
      id: newId('pl'),
      balanceAfter: shop.balance + entry.amount,
      createdAt: new Date().toISOString(),
    }
    try {
      await transact([
        {
          Update: {
            TableName: TABLE_NAME,
            Key: partnerKey(partnerId),
            UpdateExpression: 'SET balance = :after',
            ConditionExpression: 'balance = :before',
            ExpressionAttributeValues: { ':before': shop.balance, ':after': full.balanceAfter },
          },
        },
        {
          Put: {
            TableName: TABLE_NAME,
            Item: item({ pk: pk.partner(partnerId), sk: sk('PLEDGER', `${full.createdAt}#${full.id}`) }, 'PLEDGER', full),
          },
        },
        ...also,
      ])
      return full
    } catch (err) {
      if (!(err instanceof ConditionFailed)) throw err
      // The balance moved, or a linked write's condition failed (e.g. already settled): re-check
      if (also.length && attempt === 2) throw err
    }
  }
  throw new ConditionFailed('shop wallet busy')
}

export const listShopLedger = async (partnerId: string) =>
  (await queryModel<PartnerLedgerEntry>(pk.partner(partnerId), 'PLEDGER')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

// Pays the shop for a delivered order, once (the order's `settled` is the guard)
export async function settleOrder(userId: string, order: Order, catalog?: Product[]): Promise<void> {
  if (!order.partnerId || order.settled || order.status !== 'delivered') return
  const shop = await getPartner(order.partnerId)
  const first = order.items[0]?.productId
  const product =
    catalog?.find((p) => p.id === first) ?? (first ? await getItem<Product>({ pk: pk.catalog, sk: sk('PRODUCT', first) }) : undefined)
  const category = product?.category ?? 'egift'
  const s = settlement(order, shop, category)
  const at = new Date().toISOString()
  await shopWallet(
    order.partnerId,
    { kind: 'sale', amount: s.shopNet, orderId: order.id, commission: s.commission, note: order.items.map((i) => i.name).join(', ') },
    [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: repo.orderKey(userId, order.id),
          UpdateExpression: 'SET settled = :s',
          ConditionExpression: 'attribute_not_exists(settled)',
          ExpressionAttributeValues: { ':s': { shopNet: s.shopNet, commission: s.commission, at } },
        },
      },
    ],
  ).catch((err) => {
    if (!(err instanceof ConditionFailed)) throw err // settled by a concurrent call
  })
}

export async function withdraw(partnerId: string): Promise<void> {
  const shop = await getPartner(partnerId)
  if (!shop || shop.balance <= 0) throw new HttpError(409, 'nothing_to_withdraw', 'The balance is empty')
  await shopWallet(partnerId, { kind: 'payout', amount: -shop.balance, note: 'Rút tiền về tài khoản ngân hàng (mô phỏng)' })
}

// ---------- refunds ----------

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

export function notifPut(owner: string, n: Omit<Notification, 'id' | 'read'>): TransactItem {
  const full: Notification = { ...n, id: newId('n'), read: false }
  return { Put: { TableName: TABLE_NAME, Item: item({ pk: pk.user(owner), sk: sk('NOTIF', full.id) }, 'NOTIF', full, owner) } }
}

const REFUNDABLE: Order['status'][] = ['paid', 'scheduled', 'out_for_delivery', 'failed', 'delivered']

// Money back to the user's wallet with the order moved to `refunded` in the same transaction. A settled order
// also takes the shop's share back from the shop's wallet.
export async function refundOrder(
  userId: string,
  orderId: string,
  opts: { amount?: number; reason: string },
): Promise<Order> {
  const order = await repo.getOrder(userId, orderId)
  if (!order) throw new HttpError(404, 'not_found', 'No such order')
  if (!REFUNDABLE.includes(order.status) || order.type === 'group')
    throw new HttpError(409, 'not_refundable', 'This order cannot be refunded')
  const amount = Math.min(opts.amount ?? order.total, order.total - (order.refundedAmount ?? 0))
  if (amount <= 0) throw new HttpError(409, 'not_refundable', 'Nothing left to refund')
  const at = new Date().toISOString()
  const full = amount + (order.refundedAmount ?? 0) >= order.total
  await payments.credit({
    userId,
    amount,
    kind: 'refund',
    orderId,
    note: `Hoàn tiền: ${opts.reason}`,
    with: [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: repo.orderKey(userId, orderId),
          UpdateExpression: 'SET #s = :next, statusHistory = :h, refundedAmount = :r',
          ConditionExpression: '#s = :current',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: {
            ':next': full ? 'refunded' : order.status,
            ':h': full ? [...order.statusHistory, { status: 'refunded', at, note: opts.reason }] : order.statusHistory,
            ':r': (order.refundedAmount ?? 0) + amount,
            ':current': order.status,
          },
        },
      },
      notifPut(userId, {
        type: 'payment',
        title: `Đã hoàn ${vnd(amount)} vào ví`,
        body: `${order.items.map((i) => i.name).join(', ') || 'Đơn chuyển tiền'}: ${opts.reason}`,
        link: `/orders/${orderId}`,
        createdAt: at,
      }),
    ],
  })
  if (order.settled && order.partnerId) {
    const back = Math.min(amount, order.settled.shopNet)
    await shopWallet(order.partnerId, { kind: 'refund', amount: -back, orderId, note: opts.reason })
  }
  return (await repo.getOrder(userId, orderId))!
}

// ---------- the shop's order queue ----------

// GSI1 keys that put an order into its shop's queue (set when the order is created)
export const shopIndex = (partnerId: string | undefined, createdAt: string) =>
  partnerId ? { gsi1pk: gsi.shop(partnerId), gsi1sk: createdAt } : {}

export async function shopOrders(partnerId: string): Promise<(Order & { owner: string })[]> {
  const raw = await queryGsi1(gsi.shop(partnerId))
  return raw
    .filter((i) => i.model === 'ORDER')
    .map((i) => ({ ...strip<Order>(i), owner: String(i.owner) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// How many live orders each delivery slot of a shop already has (capacity, §3.5)
export async function slotLoad(partnerId: string): Promise<Map<string, number>> {
  const load = new Map<string, number>()
  for (const o of await shopOrders(partnerId))
    if (o.deliverySlot && !['cancelled', 'refunded', 'pending_approval'].includes(o.status))
      load.set(o.deliverySlot.slotId, (load.get(o.deliverySlot.slotId) ?? 0) + 1)
  return load
}

// Enough detail for the shop to deliver and print the card
export async function toShopOrder(o: Order & { owner: string }): Promise<ShopOrder> {
  const [recipient, card] = await Promise.all([
    o.recipientId ? repo.getRecipient(o.owner, o.recipientId) : undefined,
    o.cardId ? repo.getCard(o.owner, o.cardId) : undefined,
  ])
  return {
    ...o,
    recipientName: o.delivery?.name ?? recipient?.name ?? o.recipientName,
    card: card && {
      message: card.message,
      publicSlug: card.publicSlug,
      templateId: card.templateId,
      style: card.style,
      fromNames: card.fromNames,
    },
  }
}

// When a paid parcel must be accepted (§9.2): 30 minutes, and at least 2 hours before the slot starts
export const ACCEPT_MINUTES = 30
export function acceptDeadline(slotStartIso: string | undefined, now: Date): string {
  const in30 = now.getTime() + ACCEPT_MINUTES * 60_000
  const before = slotStartIso ? new Date(slotStartIso).getTime() - 2 * 3_600_000 : in30
  return new Date(Math.max(now.getTime() + 5 * 60_000, Math.min(in30, before))).toISOString()
}

// ---------- offers: shop and Giftie vouchers for everyone (§3.2) ----------

export const offerKey = (id: string) => ({ pk: pk.catalog, sk: sk('OFFER', id) })
export const listOffers = () => queryModel<Voucher>(pk.catalog, 'OFFER')

// The offers a user may use now: active, started, not expired, within budget and usage cap, under the per-user
// limit, and from an active shop
export function usableOffers(offers: Voucher[], partners: Partner[], usedByUser: Map<string, number>, now: Date): Voucher[] {
  const iso = now.toISOString()
  const activeShops = new Set(partners.filter((p) => p.status === 'active').map((p) => p.id))
  return offers.filter(
    (v) =>
      v.status === 'active' &&
      (!v.startsAt || v.startsAt <= iso) &&
      v.expiresAt >= iso &&
      (v.owner !== 'partner' || (v.partnerId && activeShops.has(v.partnerId))) &&
      (v.usageCap === undefined || (v.usedCount ?? 0) < v.usageCap) &&
      (v.budget === undefined || (v.discountGiven ?? 0) < v.budget) &&
      (v.perUserLimit === undefined || (usedByUser.get(v.id) ?? 0) < v.perUserLimit),
  )
}

// The user's own wallet vouchers plus the offers they may use now: what pricing and payment choose from
export async function vouchersFor(userId: string, now = new Date()): Promise<Voucher[]> {
  const [own, offers, partners, orders] = await Promise.all([
    repo.listVouchers(userId),
    listOffers(),
    loadPartners(),
    repo.listOrders(userId),
  ])
  const used = new Map<string, number>()
  for (const o of orders)
    if (!['pending_approval', 'cancelled', 'refunded'].includes(o.status))
      for (const id of o.voucherIds) used.set(id, (used.get(id) ?? 0) + 1)
  return [...own, ...usableOffers(offers, partners, used, now)]
}

// The writes that record the offers used by a paid order: usage and budget (conditional, so a voucher can't go
// over its cap when two orders pay at once) and a redemption for the shop's report
export function redemptionWrites(userId: string, order: Order, offers: Voucher[], at: string): TransactItem[] {
  return (order.voucherDiscounts ?? []).flatMap((d) => {
    const v = offers.find((x) => x.id === d.voucherId && x.owner)
    if (!v) return []
    const r: Redemption = { id: newId('rd'), voucherId: v.id, code: v.code, orderId: order.id, userId, discount: d.amount, at }
    const conditions = ['#st = :active']
    const values: Record<string, unknown> = { ':one': 1, ':d': d.amount, ':active': 'active', ':zero': 0 }
    if (v.usageCap !== undefined) {
      conditions.push('(attribute_not_exists(usedCount) OR usedCount < :cap)')
      values[':cap'] = v.usageCap
    }
    if (v.budget !== undefined) {
      conditions.push('(attribute_not_exists(discountGiven) OR discountGiven <= :room)')
      values[':room'] = v.budget - d.amount
    }
    return [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: offerKey(v.id),
          UpdateExpression: 'SET usedCount = if_not_exists(usedCount, :zero) + :one, discountGiven = if_not_exists(discountGiven, :zero) + :d',
          ConditionExpression: conditions.join(' AND '),
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: values,
        },
      },
      {
        Put: {
          TableName: TABLE_NAME,
          Item: item({ pk: v.partnerId ? pk.partner(v.partnerId) : 'GIFTIE', sk: sk('REDEEM', `${at}#${r.id}`) }, 'REDEEM', r),
        },
      },
    ]
  })
}

export const listRedemptions = async (partnerId: string) =>
  (await queryModel<Redemption>(pk.partner(partnerId), 'REDEEM')).sort((a, b) => b.at.localeCompare(a.at))

// ---------- audit log ----------

export async function audit(e: Omit<AuditEntry, 'id' | 'at'>): Promise<void> {
  const full: AuditEntry = { ...e, id: newId('au'), at: new Date().toISOString() }
  await transact([{ Put: { TableName: TABLE_NAME, Item: item({ pk: pk.audit, sk: sk('AUDIT', `${full.at}#${full.id}`) }, 'AUDIT', full) } }])
}

export const listAudit = async () =>
  (await queryModel<AuditEntry>(pk.audit, 'AUDIT')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 1000)

// ---------- access ----------

export const forbidden = () => new HttpError(403, 'forbidden', 'Not allowed')

// The caller's shop: they must be a member, and the shop must not be suspended (a suspended shop can still see
// and deliver its open orders: `allowSuspended`)
export async function requireShop(userId: string, opts: { owner?: boolean; allowSuspended?: boolean } = {}) {
  const member = await getMember(userId)
  if (!member) throw forbidden()
  const shop = await getPartner(member.partnerId)
  if (!shop) throw forbidden()
  if (shop.status === 'suspended' && !opts.allowSuspended)
    throw new HttpError(403, 'shop_suspended', 'This shop is suspended: contact Giftie')
  if (opts.owner && member.role !== 'owner') throw new HttpError(403, 'owner_only', 'Only the shop owner can do this')
  // First visit after the invite: the shop goes live
  if (shop.status === 'invited') {
    const live = await updateItem<Partner>(partnerKey(shop.id), { status: 'active' })
    forgetPartners()
    return { member, shop: live }
  }
  return { member, shop }
}

export const putPartnerWrite = (p: Partner): TransactItem => ({
  Put: { TableName: TABLE_NAME, Item: item(partnerKey(p.id), 'PARTNER', p) },
})
export const putMemberWrite = (m: PartnerMember): TransactItem => ({
  Put: { TableName: TABLE_NAME, Item: item(memberKey(m.userId), 'MEMBER', m) },
})
