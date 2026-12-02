import { PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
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
  ShopPayouts,
  Voucher,
  VoucherState,
  WalletVoucher,
} from '../../src/shared/contracts'
import {
  ConditionFailed,
  TABLE_NAME,
  doc,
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
import { refundLeft, refundSplit, type RefundPayer } from '../../src/lib/refund'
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
    return [{ voucherId: v.id, amount: -l.amount, funder: v.funder === 'shop' ? 'shop' : 'giftie', free_ship: v.type === 'free_ship' }]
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

type ShopMove = Omit<PartnerLedgerEntry, 'id' | 'balanceAfter' | 'createdAt'>

// The writes for one movement on a shop's wallet: the balance only if it's still what we read (optimistic lock, like
// the user wallet in payment.ts) and the ledger entry, so they can join another transaction (a refund)
function shopWalletItems(shop: Pick<Partner, 'id' | 'balance'>, entry: ShopMove): { items: TransactItem[]; entry: PartnerLedgerEntry } {
  const full: PartnerLedgerEntry = { ...entry, id: newId('pl'), balanceAfter: shop.balance + entry.amount, createdAt: new Date().toISOString() }
  return {
    entry: full,
    items: [
      {
        Update: {
          TableName: TABLE_NAME,
          Key: partnerKey(shop.id),
          UpdateExpression: 'SET balance = :after',
          ConditionExpression: 'balance = :before',
          ExpressionAttributeValues: { ':before': shop.balance, ':after': full.balanceAfter },
        },
      },
      {
        Put: {
          TableName: TABLE_NAME,
          Item: item({ pk: pk.partner(shop.id), sk: sk('PLEDGER', `${full.createdAt}#${full.id}`) }, 'PLEDGER', full),
        },
      },
    ],
  }
}

// One movement on a shop's simulated wallet, retried if the balance moved meanwhile
async function shopWallet(partnerId: string, entry: ShopMove, also: TransactItem[] = []): Promise<PartnerLedgerEntry> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const shop = await getPartner(partnerId)
    if (!shop) throw new HttpError(404, 'not_found', 'No such shop')
    const move = shopWalletItems(shop, entry)
    try {
      await transact([...move.items, ...also])
      return move.entry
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
    {
      kind: 'sale',
      amount: s.shopNet,
      orderId: order.id,
      commission: s.commission,
      availableAt: releaseAt(at),
      note: order.items.map((i) => i.name).join(', '),
    },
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

// ---------- payout holding period (SPEC §9.4.11) ----------

// A delivered order's money stays with Giftie for a return window before the shop can withdraw it, so a refund
// after delivery comes out of money the shop still has
export const PAYOUT_HOLD_DAYS = Number(process.env.PAYOUT_HOLD_DAYS ?? 7)
export const releaseAt = (settledAt: string, days = PAYOUT_HOLD_DAYS) =>
  new Date(new Date(settledAt).getTime() + days * 86_400_000).toISOString()

// What is held: per order whose sale isn't released yet, the sale minus what was refunded from it (never below 0).
// Everything else (released sales, payouts, refunds of released orders) is available. A sale written before the
// holding period existed has no availableAt and counts as released.
export function payoutSplit(balance: number, ledger: PartnerLedgerEntry[], now = new Date()) {
  // Compared as instants, not strings: "…00Z" and "…00.000Z" are the same moment
  const heldSales = ledger.filter((l) => l.kind === 'sale' && l.orderId && l.availableAt && Date.parse(l.availableAt) > now.getTime())
  let held = 0
  for (const sale of heldSales) {
    const refunded = ledger.filter((l) => l.kind === 'refund' && l.orderId === sale.orderId).reduce((s, l) => s + l.amount, 0)
    held += Math.max(0, sale.amount + refunded)
  }
  const nextRelease = heldSales.map((l) => l.availableAt!).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  return { balance, held, available: balance - held, holdDays: PAYOUT_HOLD_DAYS, ...(nextRelease ? { nextRelease } : {}) }
}

export async function shopPayouts(partnerId: string, now = new Date()): Promise<ShopPayouts> {
  const [shop, ledger] = await Promise.all([getPartner(partnerId), listShopLedger(partnerId)])
  if (!shop) throw new HttpError(404, 'not_found', 'No such shop')
  return { ...payoutSplit(shop.balance, ledger, now), ledger }
}

// Withdraws what is available now; money still in its holding period stays
export async function withdraw(partnerId: string, now = new Date()): Promise<void> {
  const { available } = await shopPayouts(partnerId, now)
  if (available <= 0) throw new HttpError(409, 'nothing_to_withdraw', 'Nothing is available to withdraw yet')
  await shopWallet(partnerId, { kind: 'payout', amount: -available, note: 'Rút tiền về tài khoản ngân hàng (mô phỏng)' })
}

// ---------- refunds ----------

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

export function notifPut(owner: string, n: Omit<Notification, 'id' | 'read'>): TransactItem {
  const full: Notification = { ...n, id: newId('n'), read: false }
  return { Put: { TableName: TABLE_NAME, Item: item({ pk: pk.user(owner), sk: sk('NOTIF', full.id) }, 'NOTIF', full, owner) } }
}

const REFUNDABLE: Order['status'][] = ['paid', 'scheduled', 'out_for_delivery', 'failed', 'delivered']

// A fully refunded order gives its shop and Giftie offers back: the user may use them again (usesByVoucher skips
// refunded orders), so each offer's use count and budget give that use back too. Never below zero; the user's own
// wallet vouchers aren't offers and an order whose use was never counted is left alone (the condition fails).
async function returnOffers(order: Order): Promise<void> {
  for (const d of order.voucherDiscounts ?? []) {
    await doc
      .send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: offerKey(d.voucherId),
          UpdateExpression: 'SET usedCount = usedCount - :one, discountGiven = discountGiven - :d',
          ConditionExpression: 'attribute_exists(pk) AND usedCount >= :one AND discountGiven >= :d',
          ExpressionAttributeValues: { ':one': 1, ':d': d.amount },
        }),
      )
      .catch((err: Error) => {
        if (err.name !== 'ConditionalCheckFailedException') throw err
      })
  }
}

// Money back to the user's wallet, the order's refund total (and `refunded` once it's all back), the user's inbox
// item and, after delivery, the shop giving back its part (refundSplit): one transaction, so the user is never paid
// back without the shop's wallet moving too. Conditional on the status and refund total it read, so two refunds
// can't both pass; on a race it re-reads and tries again.
export async function refundOrder(
  userId: string,
  orderId: string,
  opts: { amount?: number; reason: string; payer?: RefundPayer },
): Promise<Order> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [order, profile] = await Promise.all([repo.getOrder(userId, orderId), repo.getProfile(userId)])
    if (!order) throw new HttpError(404, 'not_found', 'No such order')
    if (!REFUNDABLE.includes(order.status) || order.type === 'group')
      throw new HttpError(409, 'not_refundable', 'This order cannot be refunded')
    const amount = Math.min(opts.amount ?? order.total, refundLeft(order))
    if (amount <= 0) throw new HttpError(409, 'not_refundable', 'Nothing left to refund')
    const split = refundSplit(order, amount, opts.payer)
    const shop = split.shop > 0 && order.partnerId ? await getPartner(order.partnerId) : undefined
    const shopPart = shop ? split.shop : 0
    const shopMove = shop
      ? shopWalletItems(shop, { kind: 'refund', amount: -shopPart, refundOf: amount, orderId, note: opts.reason })
      : undefined
    const at = new Date().toISOString()
    const before = order.refundedAmount ?? 0
    const full = before + amount >= order.total
    try {
      await payments.credit({
        userId,
        amount,
        kind: 'refund',
        orderId,
        note: `Hoàn tiền: ${opts.reason}`,
        expectBalance: profile.walletBalance,
        with: [
          {
            Update: {
              TableName: TABLE_NAME,
              Key: repo.orderKey(userId, orderId),
              UpdateExpression: 'SET #s = :next, statusHistory = :h, refundedAmount = :r, refundedByShop = :byShop',
              ConditionExpression: `#s = :current AND ${order.refundedAmount === undefined ? 'attribute_not_exists(refundedAmount)' : 'refundedAmount = :before'}`,
              ExpressionAttributeNames: { '#s': 'status' },
              ExpressionAttributeValues: {
                ':next': full ? 'refunded' : order.status,
                ':h': full ? [...order.statusHistory, { status: 'refunded', at, note: opts.reason }] : order.statusHistory,
                ':r': before + amount,
                ':byShop': (order.refundedByShop ?? 0) + shopPart,
                ':current': order.status,
                ...(order.refundedAmount === undefined ? {} : { ':before': before }),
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
          ...(shopMove?.items ?? []),
        ],
      })
      if (full) await returnOffers(order)
      return (await repo.getOrder(userId, orderId))!
    } catch (err) {
      // The user's balance, the shop's balance or the order moved meanwhile: read again
      if (!(err instanceof ConditionFailed)) throw err
    }
  }
  throw new HttpError(409, 'changed', 'The order changed meanwhile: refresh and try again')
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

// Where a voucher stands for one user, in the order a person would ask: gone for good (expired, used up by them),
// then on hold (paused, shop suspended, not started), then out of stock for everyone. undefined: never shown
// (a shop's draft, pending or rejected offer).
export function voucherState(
  v: Voucher,
  activeShops: Set<string>,
  usedByUser: Map<string, number>,
  now: Date,
): VoucherState | undefined {
  const iso = now.toISOString()
  const offer = v.funder !== undefined
  if (offer && v.status !== 'active' && v.status !== 'paused' && v.status !== 'expired') return undefined
  if (v.expiresAt < iso || v.status === 'expired') return 'expired'
  if (v.perUserLimit !== undefined && (usedByUser.get(v.id) ?? 0) >= v.perUserLimit) return 'used'
  if (v.status === 'paused' || (v.funder === 'shop' && !(v.partnerId && activeShops.has(v.partnerId)))) return 'paused'
  if (v.startsAt && v.startsAt > iso) return 'upcoming'
  if ((v.usageCap !== undefined && (v.usedCount ?? 0) >= v.usageCap) || (v.budget !== undefined && (v.discountGiven ?? 0) >= v.budget))
    return 'soldOut'
  return 'usable'
}

const activeShopIds = (partners: Partner[]) => new Set(partners.filter((p) => p.status === 'active').map((p) => p.id))

// The offers a user may use now: active, started, not expired, within budget and usage cap, under the per-user
// limit, and from an active shop
export function usableOffers(offers: Voucher[], partners: Partner[], usedByUser: Map<string, number>, now: Date): Voucher[] {
  const active = activeShopIds(partners)
  return offers.filter((v) => voucherState(v, active, usedByUser, now) === 'usable')
}

// Times each voucher went into one of the user's orders that went ahead (not waiting, cancelled or refunded)
export function usesByVoucher(orders: Pick<Order, 'status' | 'voucherIds'>[]): Map<string, number> {
  const used = new Map<string, number>()
  for (const o of orders)
    if (!['pending_approval', 'cancelled', 'refunded'].includes(o.status))
      for (const id of o.voucherIds) used.set(id, (used.get(id) ?? 0) + 1)
  return used
}

// A code the user typed in the Wallet: which offer, and when. Lives in the user's partition, so a demo reset clears it.
interface Claim {
  offerId: string
  code: string
  at: string
}
export const claimKey = (userId: string, offerId: string) => ({ pk: pk.user(userId), sk: sk('CLAIM', offerId) })

async function voucherContext(userId: string) {
  const [own, offers, partners, orders, claims] = await Promise.all([
    repo.listVouchers(userId),
    listOffers(),
    loadPartners(),
    repo.listOrders(userId),
    queryModel<Claim>(pk.user(userId), 'CLAIM'),
  ])
  const claimed = new Set(claims.map((c) => c.offerId))
  // A code-only offer exists for the user once they've typed its code
  const visible = offers.filter((o) => !o.codeOnly || claimed.has(o.id))
  return { own, offers, visible, partners, used: usesByVoucher(orders), claimed }
}

// The user's own wallet vouchers plus the offers they may use now: what pricing and payment choose from
export async function vouchersFor(userId: string, now = new Date()): Promise<Voucher[]> {
  const c = await voucherContext(userId)
  return [...c.own, ...usableOffers(c.visible, c.partners, c.used, now)]
}

const SHOW_EXPIRED_DAYS = 30
const STATE_ORDER: VoucherState[] = ['usable', 'upcoming', 'paused', 'soldOut', 'used', 'expired']

function toWallet(
  v: Voucher,
  c: { partners: Partner[]; used: Map<string, number>; claimed: Set<string> },
  active: Set<string>,
  now: Date,
): WalletVoucher | undefined {
  const state = voucherState(v, active, c.used, now)
  if (!state) return undefined
  return {
    ...v,
    source: v.funder ?? 'mine',
    state,
    timesUsed: c.used.get(v.id) ?? 0,
    shopName: v.partnerId ? (c.partners.find((p) => p.id === v.partnerId)?.name ?? v.scope.merchant) : v.scope.merchant,
    ...(c.claimed.has(v.id) ? { redeemed: true } : {}),
  }
}

// Every voucher the Wallet lists: the user's own, shop and Giftie offers they can see (code-only ones once
// redeemed), with what's usable first and used or recently expired ones kept, greyed, at the end
export async function walletVouchers(userId: string, now = new Date()): Promise<WalletVoucher[]> {
  const c = await voucherContext(userId)
  const active = activeShopIds(c.partners)
  const oldest = new Date(now.getTime() - SHOW_EXPIRED_DAYS * 86_400_000).toISOString()
  return [...c.own, ...c.visible]
    .map((v) => toWallet(v, c, active, now))
    .filter((v): v is WalletVoucher => !!v && (v.state !== 'expired' || v.expiresAt >= oldest))
    .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.expiresAt.localeCompare(b.expiresAt))
}

// Wrong codes allowed per user per hour: enough for typos, too few to guess codes
export const REDEEM_TRIES_PER_HOUR = 10

async function countWrongCode(userId: string, now: Date): Promise<number> {
  const { Attributes } = await doc.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { pk: pk.user(userId), sk: sk('RATE', `redeem#${now.toISOString().slice(0, 13)}`) },
      UpdateExpression: 'ADD tries :one SET model = :model, #owner = :owner, #ttl = :ttl',
      ExpressionAttributeNames: { '#owner': 'owner', '#ttl': 'ttl' },
      ExpressionAttributeValues: { ':one': 1, ':model': 'RATE', ':owner': userId, ':ttl': Math.floor(now.getTime() / 1000) + 2 * 3600 },
      ReturnValues: 'UPDATED_NEW',
    }),
  )
  return Number(Attributes?.tries ?? 1)
}

const REDEEM_REFUSED: Partial<Record<VoucherState, [string, string]>> = {
  expired: ['code_expired', 'Mã này đã hết hạn'],
  used: ['code_used', 'Bạn đã dùng hết lượt của mã này'],
  paused: ['code_paused', 'Mã này đang tạm dừng, thử lại sau'],
  soldOut: ['code_sold_out', 'Mã này đã hết lượt dùng'],
}

// Adds an offer to the user's Wallet by its code. A code-only offer becomes usable for them; a public one is already
// in their deals, so it's only marked as theirs. Wrong codes count toward a small hourly limit.
export async function redeemCode(userId: string, raw: string, now = new Date()): Promise<{ voucher: WalletVoucher; alreadyPublic: boolean }> {
  const code = raw.trim().toUpperCase()
  const c = await voucherContext(userId)
  const offer = c.offers.find((o) => o.code === code)
  const active = activeShopIds(c.partners)
  const state = offer && voucherState(offer, active, c.used, now)
  if (!offer || !state) {
    if ((await countWrongCode(userId, now)) > REDEEM_TRIES_PER_HOUR)
      throw new HttpError(429, 'too_many_tries', 'Bạn đã nhập sai quá nhiều lần, thử lại sau một giờ')
    if (c.own.some((v) => v.code === code)) throw new HttpError(409, 'already_have', 'Mã này đã có trong ví của bạn')
    throw new HttpError(404, 'unknown_code', 'Mã không đúng hoặc không còn hiệu lực')
  }
  if (c.claimed.has(offer.id)) throw new HttpError(409, 'already_have', 'Mã này đã có trong ví của bạn')
  const refused = REDEEM_REFUSED[state]
  if (refused) throw new HttpError(409, refused[0], refused[1])
  const claim: Claim = { offerId: offer.id, code, at: now.toISOString() }
  try {
    await doc.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: item(claimKey(userId, offer.id), 'CLAIM', claim, userId),
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    )
  } catch (err) {
    if ((err as Error).name === 'ConditionalCheckFailedException')
      throw new HttpError(409, 'already_have', 'Mã này đã có trong ví của bạn')
    throw err
  }
  c.claimed.add(offer.id)
  return { voucher: toWallet(offer, c, active, now)!, alreadyPublic: !offer.codeOnly }
}

// The writes that record the offers used by a paid order: usage and budget (conditional, so a voucher can't go
// over its cap when two orders pay at once) and a redemption for the shop's report
export function redemptionWrites(userId: string, order: Order, offers: Voucher[], at: string): TransactItem[] {
  return (order.voucherDiscounts ?? []).flatMap((d) => {
    const v = offers.find((x) => x.id === d.voucherId && x.funder)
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
