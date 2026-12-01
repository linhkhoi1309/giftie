import type {
  Contribution,
  DeadlineAction,
  DeliverySlot,
  FundDetail,
  GroupFeedItem,
  GroupFund,
  Notification,
  Order,
  OrderItem,
  Product,
  PublicFund,
  Recipient,
} from '../../src/shared/contracts'
import { addDays, daysBetween, nextOccurrence } from '../../src/lib/dates'
import { buildGroupCard } from '../../src/lib/groupCard'
import { userToday } from './clock'
import { ConditionFailed, TABLE_NAME, gsi, item, newId, pk, sk, transact, type TransactItem } from './db'
import { HttpError, notFound } from './http'
import { jobPut, type Job } from './jobs'
import { afterPayment, buildPendingOrder, cartFromCatalog, deliveryJob, quoteOrder, type Quote } from './orders'
import { payments } from './payment'
import { checkPin } from './pin'
import * as repo from './repo'
import { loadPartners, mixedShops, shopIndex, shopOf, voucherDiscounts, vouchersFor } from './partners'
import { slotsFor } from './slots'

// Group gifting (PLAN.md §4.5, B3.2–B3.6, B4.8). The fund lives in the organizer's partition (USER#<organizer>,
// FUND#<id>), its contributions and feed in FUND#<id> (contributors aren't users). Money rules:
// - The organizer pre-approves the plan and a max price with their PIN. At 100% the backend (never the agent)
//   orders the plan if the server-recomputed price fits both the approved max and what was collected; otherwise
//   it stops and asks the organizer to approve again.
// - Contributors other than the organizer are demo people with no wallet. The organizer's own share came out of
//   their demo wallet (a `contribution` ledger entry), so any refund of it goes back there as a `refund` entry.
// - Status changes are conditional writes on the status we read, so two requests can't both auto-buy or refund.

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`
const OPEN = ['collecting', 'extended'] as const

export const isOpen = (f: Pick<GroupFund, 'status'>) => (OPEN as readonly string[]).includes(f.status)

const notCollecting = () => new HttpError(409, 'not_collecting', 'This fund is no longer collecting')
const notApproved = () => new HttpError(409, 'not_approved', 'The organizer has not pre-approved this fund yet')

// ---------- pure parts ----------

// Each paid contributor's share of a refund, proportional to what they paid, in whole thousands; the rounding
// remainder goes to the first payer so the shares add up to exactly `amount`
export function refundShares(paid: Pick<Contribution, 'id' | 'amount'>[], amount: number): Map<string, number> {
  const shares = new Map<string, number>()
  const total = paid.reduce((s, c) => s + c.amount, 0)
  if (amount <= 0 || !total) return shares
  let given = 0
  for (const c of paid) {
    const share = Math.floor((amount * c.amount) / total / 1000) * 1000
    shares.set(c.id, share)
    given += share
  }
  shares.set(paid[0].id, shares.get(paid[0].id)! + amount - given)
  for (const [id, share] of shares) if (share <= 0) shares.delete(id)
  return shares
}

// Is this contribution the organizer's own money (paid from their wallet)?
export const isOrganizerShare = (c: Contribution, fund: Pick<GroupFund, 'organizerName'>) =>
  !c.simulated && c.name === fund.organizerName

// A new payment can't take the organizer's name: refunds to that name go to the organizer's wallet, so a stranger
// on the public page typing it would turn their walletless chip-in into wallet money
export const takesOrganizerName = (name: string, fund: Pick<GroupFund, 'organizerName'>) =>
  name.trim().toLowerCase() === fund.organizerName.trim().toLowerCase()

// A fund deadline: 17:00 Vietnam time on a date of the user's shifted clock (same convention as delivery jobs)
export const deadlineAt = (date: string) => new Date(`${date}T17:00:00+07:00`).toISOString()

export function deadlineJob(fund: Pick<GroupFund, 'id' | 'deadline'>, at: string): Job {
  return {
    id: `j-fund-${fund.id}`,
    kind: 'fund_deadline',
    runAt: fund.deadline,
    payload: { fundId: fund.id },
    status: 'pending',
    attempts: 0,
    createdAt: at,
  }
}

// The cheapest single plan item whose full price (vouchers, shipping) fits what was collected
export function downgradePick(
  items: OrderItem[],
  collected: number,
  price: (items: OrderItem[]) => Quote | undefined,
): { item: OrderItem; quote: Quote } | undefined {
  return items
    .map((i) => ({ item: { ...i, quantity: 1 }, quote: price([{ ...i, quantity: 1 }]) }))
    .filter((x): x is { item: OrderItem; quote: Quote } => !!x.quote && x.quote.total <= collected)
    .sort((a, b) => a.quote.total - b.quote.total)[0]
}

// ---------- writes ----------

let seq = 0
// Distinct, increasing timestamps for items written in one go, so "paid" sorts before the "reached" it caused
const stamp = (now: Date) => new Date(now.getTime() + (seq++ % 1000)).toISOString()

function feedPut(owner: string, fundId: string, kind: GroupFeedItem['kind'], text: string, at: string): TransactItem {
  const f: GroupFeedItem = { id: newId('f'), fundId, kind, text, createdAt: at }
  return { Put: { TableName: TABLE_NAME, Item: item({ pk: pk.fund(fundId), sk: sk('FEED', `${at}#${f.id}`) }, 'FEED', f, owner) } }
}

function notifPut(owner: string, n: Omit<Notification, 'id' | 'read'>): TransactItem {
  const full: Notification = { ...n, id: newId('n'), read: false }
  return { Put: { TableName: TABLE_NAME, Item: item({ pk: pk.user(owner), sk: sk('NOTIF', full.id) }, 'NOTIF', full, owner) } }
}

const contribKey = (fundId: string, id: string) => ({ pk: pk.fund(fundId), sk: sk('CONTRIB', id) })

// A status change on the fund item, only from one of `from`
function fundStatusUpdate(
  owner: string,
  fundId: string,
  from: readonly string[],
  set: Record<string, unknown>,
): TransactItem {
  const names: Record<string, string> = { '#s': 'status' }
  const values: Record<string, unknown> = {}
  const sets = Object.entries(set).map(([k, v], i) => {
    names[`#f${i}`] = k
    values[`:f${i}`] = v
    return `#f${i} = :f${i}`
  })
  from.forEach((s, i) => (values[`:from${i}`] = s))
  return {
    Update: {
      TableName: TABLE_NAME,
      Key: repo.fundKey(owner, fundId),
      UpdateExpression: `SET ${sets.join(', ')}`,
      ConditionExpression: `#s IN (${from.map((_, i) => `:from${i}`).join(', ')})`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    },
  }
}

// ---------- reads ----------

export async function fundOr404(owner: string, fundId: string): Promise<GroupFund> {
  const fund = await repo.getFund(owner, fundId)
  if (!fund) throw notFound()
  return fund
}

export async function fundDetail(owner: string, fundId: string): Promise<FundDetail> {
  const fund = await fundOr404(owner, fundId)
  const [contributions, feed] = await Promise.all([repo.listContributions(fund.id), repo.listFeed(fund.id)])
  return { fund, contributions, feed }
}

export async function publicFund(owner: string, fund: GroupFund): Promise<PublicFund> {
  const [contributions, recipient] = await Promise.all([
    repo.listContributions(fund.id),
    fund.recipientId ? repo.getRecipient(owner, fund.recipientId) : undefined,
  ])
  const remaining = Math.max(0, fund.targetAmount - fund.collected)
  const share =
    contributions.find((c) => c.status === 'unpaid')?.amount ?? fund.suggestedShare ?? contributions[0]?.amount ?? 200_000
  // Never suggest more than what's still missing (rounded up to 10k)
  const perPerson = remaining > 0 ? Math.min(share, Math.ceil(remaining / 10_000) * 10_000) : share
  return {
    fund: {
      title: fund.title,
      organizerName: fund.organizerName,
      targetAmount: fund.targetAmount,
      collected: fund.collected,
      status: fund.status,
      deadline: fund.deadline,
      publicSlug: fund.publicSlug,
    },
    recipientName: recipient?.name ?? '',
    contributions: contributions.map(({ name, amount, status }) => ({ name, amount, status })),
    suggestedAmount: perPerson,
    openJoin: fund.openJoin,
  }
}

// ---------- create + pre-approve (B3.2) ----------

export interface NewFund {
  title: string
  recipientId: string
  items: { productId: string; quantity?: number }[]
  // The other people chipping in, if the organizer named them (the organizer isn't one of them). Without names the
  // fund is open: anyone with the link joins under their own name (REFINEMENT.md).
  members?: string[]
  expectedPeople?: number // "about 6 of us": only for the suggested share
  perPerson?: number
  deadlineDate?: string // YYYY-MM-DD on the user's clock; default 3 days from today
}

export async function createFund(owner: string, input: NewFund, catalog: Product[], now = new Date()) {
  const [profile, recipient, vouchers] = await Promise.all([
    repo.getStoredProfile(owner),
    repo.getRecipient(owner, input.recipientId),
    vouchersFor(owner, now),
  ])
  if (!recipient) throw new HttpError(400, 'unknown_recipient', 'Group gifts only go to people saved in the profile')
  const cart = cartFromCatalog(input.items, catalog, true)
  if ('unknown' in cart) throw new HttpError(400, 'unknown_products', `Unknown products: ${cart.unknown.join(', ')}`)
  // A group gift comes from one shop (docs/PARTNERS.md §9.3)
  const shops = shopOf(input.items.map((i) => i.productId), catalog)
  if ('mixed' in shops) throw mixedShops(shops.mixed)
  const members = [...new Set((input.members ?? []).map((m) => m.trim()).filter(Boolean))].slice(0, 20)
  const openJoin = members.length === 0

  const today = userToday(profile.timeOffsetDays, now)
  const quote = quoteOrder(cart, vouchers, undefined, now)
  // Enough to cover the plan with shipping, rounded up to 10k: split over the named members, or over the expected
  // headcount (default 5) just to suggest a share when the fund is open
  const roundUp = (n: number) => Math.ceil(n / 10_000) * 10_000
  const heads = members.length || Math.min(50, Math.max(2, input.expectedPeople ?? 5))
  const perPerson = input.perPerson ?? roundUp((quote.total + 20_000) / heads)
  const target = openJoin ? Math.max(roundUp(quote.total + 20_000), input.perPerson ? perPerson * heads : 0) : perPerson * members.length
  const date = input.deadlineDate && input.deadlineDate > today ? input.deadlineDate : addDays(today, 3)
  const at = now.toISOString()
  const items = cart.items.map(({ productId, name, price, quantity }) => ({ productId, name, price, quantity }))
  const fund: GroupFund = {
    id: newId('fund'),
    organizerName: profile.name,
    title: input.title.slice(0, 60),
    recipientId: recipient.id,
    giftPlan: { summary: `${items.map((i) => i.name).join(' + ')} + thiệp chung`, items },
    targetAmount: target,
    collected: 0,
    approvedMaxPrice: 0,
    approvalAt: '', // set by the organizer's PIN pre-approval
    status: 'collecting',
    deadline: deadlineAt(date),
    publicSlug: newId('quy').slice(4),
    ...(openJoin ? { openJoin: true } : {}),
    suggestedShare: perPerson,
  }
  const contributions: Contribution[] = members.map((name, i) => ({
    id: `c-${fund.id}-${i + 1}`,
    fundId: fund.id,
    name,
    amount: perPerson,
    status: 'unpaid',
    simulated: true,
  }))
  await transact([
    {
      Put: {
        TableName: TABLE_NAME,
        Item: item({ ...repo.fundKey(owner, fund.id), gsi1pk: gsi.slug(fund.publicSlug), gsi1sk: 'FUND' }, 'FUND', fund, owner),
        ConditionExpression: 'attribute_not_exists(pk)',
      },
    },
    ...contributions.map(
      (c): TransactItem => ({ Put: { TableName: TABLE_NAME, Item: item(contribKey(fund.id, c.id), 'CONTRIB', c, owner) } }),
    ),
    feedPut(
      owner,
      fund.id,
      'created',
      openJoin
        ? `${profile.name} đã tạo quỹ: mục tiêu ${vnd(target)}, ai có link đều góp được`
        : `${profile.name} đã tạo quỹ: ${members.length} người × ${vnd(perPerson)}`,
      at,
    ),
  ])
  return { fund, contributions, planTotal: quote.total, recipient }
}

// POST /funds/:id/approve: the PIN pre-approval. Approving again after auto-buy stopped (price above the old max)
// resumes the purchase.
export async function approveFund(owner: string, fundId: string, pin: string, approvedMaxPrice: number, catalog: () => Promise<Product[]>, now = new Date()) {
  await checkPin(owner, pin, now)
  const fund = await fundOr404(owner, fundId)
  if (!isOpen(fund) && fund.status !== 'reached') throw notCollecting()
  const at = now.toISOString()
  await transact([
    fundStatusUpdate(owner, fund.id, [fund.status], { approvedMaxPrice, approvalAt: at }),
    feedPut(owner, fund.id, 'created', `${fund.organizerName} đã duyệt trước kế hoạch quà (tối đa ${vnd(approvedMaxPrice)})`, at),
    jobPut(owner, deadlineJob(fund, at)),
  ]).catch((err) => {
    if (err instanceof ConditionFailed) throw notCollecting()
    throw err
  })
  if (fund.status === 'reached') await autoBuy(owner, fund.id, await catalog(), now)
  return fundOr404(owner, fund.id)
}

// ---------- contributions (B3.3) ----------

// One payment into an open, pre-approved fund. Reaching the target triggers auto-buy in the same request.
export async function payInto(
  owner: string,
  fundId: string,
  name: string,
  amount: number,
  opts: { wish?: string; simulated?: boolean; catalog: () => Promise<Product[]>; now?: Date },
): Promise<GroupFund> {
  const now = opts.now ?? new Date()
  const [fund, contributions] = await Promise.all([fundOr404(owner, fundId), repo.listContributions(fundId)])
  if (!isOpen(fund)) throw notCollecting()
  if (!fund.approvalAt) throw notApproved()
  const at = stamp(now)
  const open = contributions.find((c) => c.status === 'unpaid' && c.name.toLowerCase() === name.toLowerCase())
  if (!open && takesOrganizerName(name, fund))
    throw new HttpError(409, 'name_taken', 'That is the organizer’s name, please use your own')
  const paid: Contribution = {
    ...(open ?? { id: newId('c'), fundId, name, simulated: !!opts.simulated }),
    amount,
    status: 'paid',
    wish: opts.wish,
    paidAt: at,
  }
  const writes: TransactItem[] = [
    {
      Update: {
        TableName: TABLE_NAME,
        Key: repo.fundKey(owner, fundId),
        UpdateExpression: 'SET collected = collected + :amount',
        ConditionExpression: '#s IN (:c, :e)',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':amount': amount, ':c': 'collecting', ':e': 'extended' },
      },
    },
    {
      Put: {
        TableName: TABLE_NAME,
        Item: item(contribKey(fundId, paid.id), 'CONTRIB', paid, owner),
        // Paying an open slot only once: a concurrent payment by the same name fails and is retried as a new one
        ConditionExpression: open ? '#cs = :unpaid' : 'attribute_not_exists(pk)',
        ExpressionAttributeNames: open ? { '#cs': 'status' } : undefined,
        ExpressionAttributeValues: open ? { ':unpaid': 'unpaid' } : undefined,
      },
    },
    feedPut(owner, fundId, 'paid', `${name} đã góp ${vnd(amount)}`, at),
  ]
  try {
    await transact(writes)
  } catch (err) {
    if (err instanceof ConditionFailed) throw notCollecting()
    throw err
  }

  const fresh = await fundOr404(owner, fundId)
  if (fresh.collected >= fresh.targetAmount) {
    let reached = false
    try {
      await transact([
        fundStatusUpdate(owner, fundId, OPEN, { status: 'reached' }),
        feedPut(owner, fundId, 'reached', 'Đã đủ 100%! Giftie đang đặt quà theo kế hoạch đã duyệt…', stamp(now)),
      ])
      reached = true
    } catch (err) {
      if (!(err instanceof ConditionFailed)) throw err // another payment reached it first
    }
    // The payment is already recorded: a failed purchase must not fail it. The fund stays `reached`, and the
    // deadline job (or the organizer approving again) retries the purchase.
    if (reached)
      await autoBuy(owner, fundId, await opts.catalog(), now).catch((err) =>
        console.error(JSON.stringify({ msg: 'auto-buy failed', owner, fundId, error: (err as Error).stack })),
      )
  }
  return fundOr404(owner, fundId)
}

export async function contributePublic(slug: string, body: { name: string; amount: number; wish?: string }, catalog: () => Promise<Product[]>) {
  const hit = await repo.findBySlug<GroupFund>(slug, 'FUND')
  if (!hit) throw notFound()
  const fund = await payInto(hit.owner, hit.item.id, body.name, body.amount, { wish: body.wish, catalog })
  return publicFund(hit.owner, fund)
}

// Demo colleagues who open the link of an open fund (no member list) and join
export const DEMO_TEAMMATES = ['Long', 'Vy', 'Thắng', 'Hoa', 'Nam', 'Linh', 'Quân', 'Mai']

// Demo: every unpaid member pays, `gapMs` apart, so the organizer's screen (polling) sees the bar fill up. An open
// fund has no unpaid members: demo colleagues join from the link with the suggested share until it's full.
export async function simulateTeammates(
  owner: string,
  fundId: string,
  catalog: () => Promise<Product[]>,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  gapMs = 2000,
): Promise<FundDetail> {
  const fund = await fundOr404(owner, fundId)
  if (!isOpen(fund)) throw notCollecting()
  if (!fund.approvalAt) throw notApproved()
  const contributions = await repo.listContributions(fundId)
  const unpaid = contributions.filter((c) => c.status === 'unpaid')
  const taken = new Set(contributions.map((c) => c.name.toLowerCase()))
  const joiners = unpaid.length
    ? unpaid
    : DEMO_TEAMMATES.filter((n) => !taken.has(n.toLowerCase()) && !takesOrganizerName(n, fund)).map((name) => ({
        name,
        amount: fund.suggestedShare ?? 200_000,
      }))
  let collected = fund.collected
  for (const [i, c] of joiners.entries()) {
    if (i) await sleep(gapMs)
    // A joiner pays at most what's still missing, so an open fund lands exactly on 100%
    const amount = unpaid.length ? c.amount : Math.min(c.amount, Math.max(10_000, fund.targetAmount - collected))
    try {
      const now = await payInto(owner, fundId, c.name, amount, { simulated: true, catalog })
      collected = now.collected
      if (!isOpen(now)) break
    } catch (err) {
      if ((err as HttpError).code === 'not_collecting') break
      throw err
    }
  }
  return fundDetail(owner, fundId)
}

// ---------- remind (B3.4) ----------

export async function remindUnpaid(owner: string, fundId: string, now = new Date()): Promise<FundDetail> {
  const fund = await fundOr404(owner, fundId)
  if (!isOpen(fund)) throw notCollecting()
  const unpaid = (await repo.listContributions(fundId)).filter((c) => c.status === 'unpaid')
  if (unpaid.length) {
    const at = now.toISOString()
    await transact([
      ...unpaid.map(
        (c): TransactItem => ({
          Update: {
            TableName: TABLE_NAME,
            Key: contribKey(fundId, c.id),
            UpdateExpression: 'SET remindedAt = :at',
            ExpressionAttributeValues: { ':at': at },
          },
        }),
      ),
      feedPut(owner, fundId, 'reminded', `Đã nhắc ${unpaid.map((c) => c.name).join(', ')}`, at),
    ])
  }
  return fundDetail(owner, fundId)
}

// ---------- ordering (B3.5) ----------

// Where and when a group gift goes: the first free slot before the person's next occasion (within a month), or
// the next free slot. Undefined for e-gifts; `false` when there's no courier to them.
function groupSlot(recipient: Recipient | undefined, physical: Product[], occasionDates: string[], today: string): DeliverySlot | undefined | false {
  if (!physical.length) return undefined
  const area = recipient?.deliveryArea ?? ''
  if (!area || physical.some((p) => !p.deliveryAreas.includes(area))) return false
  const target = occasionDates.filter((d) => daysBetween(today, d) >= 1 && daysBetween(today, d) <= 30).sort()[0]
  return slotsFor(today, target).find((s) => s.fee === 0)
}

interface Placed {
  order: Order
  total: number
}

// Orders `items` for the fund if the server price fits `limit`, moving the fund from `from` to `to` in the same
// transaction as the order, the combined card, the feed, the inbox item and the delivery job
async function placeFundOrder(
  owner: string,
  fund: GroupFund,
  items: OrderItem[],
  move: {
    from: GroupFund['status']
    to: GroupFund['status']
    limit: number
    feed: (total: number) => string
    set?: Record<string, unknown> // more fund fields to set with the status
  },
  catalog: Product[],
  now: Date,
): Promise<Placed | { over: number } | { noDelivery: true }> {
  const [profile, vouchers, recipient, occasions, contributions] = await Promise.all([
    repo.getStoredProfile(owner),
    vouchersFor(owner, now),
    fund.recipientId ? repo.getRecipient(owner, fund.recipientId) : undefined,
    repo.listOccasions(owner),
    repo.listContributions(fund.id),
  ])
  const today = userToday(profile.timeOffsetDays, now)
  const cart = cartFromCatalog(items, catalog, true)
  if ('unknown' in cart) return { over: Number.POSITIVE_INFINITY }
  const physical = catalog.filter((p) => items.some((i) => i.productId === p.id) && p.deliveryAreas.length > 0)
  const dates = occasions
    .filter((o) => o.recipientId && o.recipientId === fund.recipientId)
    .map((o) => nextOccurrence(o.date, today, o.recurring))
  const slot = groupSlot(recipient, physical, dates, today)
  if (slot === false) return { noDelivery: true }
  const quote = quoteOrder(cart, vouchers, slot, now)
  if (quote.total > move.limit) return { over: quote.total }

  const at = stamp(now)
  const shopId = cart.items.length ? catalog.find((p) => p.id === cart.items[0].productId)?.partnerId : undefined
  const shop = shopId ? (await loadPartners()).find((p) => p.id === shopId) : undefined
  const pending = buildPendingOrder({
    id: newId('ord'),
    cart,
    quote,
    recipientId: fund.recipientId,
    slot,
    at,
    // Group gifts are bought by the backend when the fund fills, so the demo courier delivers them
    shop: shop && { id: shop.id, name: shop.name, autoFulfil: true, printsCards: false },
    voucherDiscounts: voucherDiscounts(quote.lines, vouchers),
  })
  const card = buildGroupCard(fund, contributions, `Cả nhóm chúc ${recipient?.kinshipTerm ?? 'bạn'} ${recipient?.name ?? ''} thật nhiều niềm vui!`.replace(/\s+/g, ' '))
  const cardId = newId('card')
  const order: Order = {
    ...pending,
    ...afterPayment(pending, at),
    type: 'group',
    groupFundId: fund.id,
    cardId,
  }
  const { fingerprint: _f, ...stored } = order as Order & { fingerprint?: string }
  const slug = newId('c').slice(2)
  const job = deliveryJob(order, at)
  await transact([
    fundStatusUpdate(owner, fund.id, [move.from], { ...move.set, status: move.to, orderId: order.id }),
    {
      Put: {
        TableName: TABLE_NAME,
        Item: { ...item(repo.orderKey(owner, order.id), 'ORDER', stored, owner), ...shopIndex(order.partnerId, order.createdAt) },
        ConditionExpression: 'attribute_not_exists(pk)',
      },
    },
    {
      Put: {
        TableName: TABLE_NAME,
        Item: item(
          { ...repo.cardKey(owner, cardId), gsi1pk: gsi.slug(slug), gsi1sk: 'CARD' },
          'CARD',
          {
            id: cardId,
            orderId: order.id,
            templateId: card.templateId,
            message: card.message,
            style: 'wishes',
            mode: 'own',
            language: 'vi',
            fromNames: card.fromNames,
            publicSlug: slug,
            recipientId: fund.recipientId,
          },
          owner,
        ),
      },
    },
    feedPut(owner, fund.id, move.to === 'ordered' ? 'ordered' : 'downgraded', move.feed(quote.total), at),
    notifPut(owner, {
      type: 'group',
      title: `Quỹ "${fund.title}" đã đặt quà`,
      body: `${order.items.map((i) => i.name).join(', ')} · ${vnd(quote.total)}${slot ? ` · giao ${slot.date.slice(8)}/${slot.date.slice(5, 7)}, ${slot.from}–${slot.to}` : ''}`,
      link: `/orders/${order.id}`,
      createdAt: at,
    }),
    ...(job ? [jobPut(owner, job)] : []),
  ])
  return { order, total: quote.total }
}

// At 100% (B3.5): order the approved plan within approvedMaxPrice (and what was collected), then refund the rest
export async function autoBuy(owner: string, fundId: string, catalog: Product[], now = new Date()): Promise<void> {
  const fund = await fundOr404(owner, fundId)
  if (fund.status !== 'reached') return
  const limit = Math.min(fund.approvedMaxPrice, fund.collected)
  const placed = await placeFundOrder(
    owner,
    fund,
    fund.giftPlan.items,
    {
      from: 'reached',
      to: 'ordered',
      limit,
      feed: (total) => `Giftie đã đặt quà ${vnd(total)} (trong mức đã duyệt ${vnd(fund.approvedMaxPrice)})`,
    },
    catalog,
    now,
  ).catch((err) => {
    if (err instanceof ConditionFailed) return undefined // someone else placed it
    throw err
  })
  if (!placed) return
  if ('order' in placed) {
    await refundSurplus(owner, fundId, fund.collected - placed.total, now)
    return
  }
  // Stop and ask the organizer: the price went above the approved max, or there's no courier to the person
  const at = stamp(now)
  const why =
    'noDelivery' in placed
      ? 'Không giao được tới địa chỉ người nhận'
      : `Giá hiện tại ${vnd(placed.over)} cao hơn mức đã duyệt ${vnd(fund.approvedMaxPrice)}`
  await transact([
    feedPut(owner, fundId, 'reached', `${why}: cần ${fund.organizerName} duyệt lại`, at),
    notifPut(owner, {
      type: 'group',
      title: `Quỹ "${fund.title}" cần bạn duyệt lại`,
      body: `${why}. Mở quỹ để duyệt mức giá mới bằng PIN.`,
      link: `/groups/${fundId}`,
      createdAt: at,
    }),
  ])
}

// The surplus (or, on refund, everything) back to the payers. The organizer's share is real money: it's credited
// to their wallet in the same transaction as the contribution updates and the feed item.
async function giveBack(
  owner: string,
  fund: GroupFund,
  amount: number,
  mode: 'surplus' | 'all',
  now: Date,
  alsoWrite: TransactItem[] = [], // e.g. the fund's own status change, so it can't happen without the refund
) {
  const paid = (await repo.listContributions(fund.id)).filter((c) => c.status === 'paid')
  const shares = mode === 'all' ? new Map(paid.map((c) => [c.id, c.amount])) : refundShares(paid, amount)
  if (!shares.size) {
    if (alsoWrite.length) await transact(alsoWrite)
    return
  }
  const at = stamp(now)
  const total = [...shares.values()].reduce((s, x) => s + x, 0)
  const updates: TransactItem[] = paid
    .filter((c) => shares.has(c.id))
    .map((c) => ({
      Update: {
        TableName: TABLE_NAME,
        Key: contribKey(fund.id, c.id),
        UpdateExpression: mode === 'all' ? 'SET refundedAmount = :r, #s = :refunded' : 'SET refundedAmount = :r',
        ExpressionAttributeNames: mode === 'all' ? { '#s': 'status' } : undefined,
        ExpressionAttributeValues: mode === 'all' ? { ':r': shares.get(c.id), ':refunded': 'refunded' } : { ':r': shares.get(c.id) },
      },
    }))
  const text =
    mode === 'all'
      ? `Đã hoàn ${vnd(total)} cho ${shares.size} người`
      : `Hoàn tiền thừa ${vnd(total)} cho ${shares.size} người (theo phần đã góp)`
  updates.push(feedPut(owner, fund.id, 'refunded', text, at), ...alsoWrite)
  const mine = paid.find((c) => shares.has(c.id) && isOrganizerShare(c, fund))
  if (mine)
    await payments.credit({
      userId: owner,
      amount: shares.get(mine.id)!,
      kind: 'refund',
      fundId: fund.id,
      note: `${mode === 'all' ? 'Hoàn tiền' : 'Hoàn tiền thừa'} quỹ ${fund.title}`,
      with: updates,
    })
  else await transact(updates)
}

const refundSurplus = async (owner: string, fundId: string, surplus: number, now: Date) => {
  if (surplus <= 0) return
  await giveBack(owner, await fundOr404(owner, fundId), surplus, 'surplus', now)
}

// ---------- deadlines (B3.6) ----------

// The deadline passed (the worker's fund_deadline job, or the "expire now" demo button)
export async function expireFund(owner: string, fundId: string, now = new Date(), demo = false): Promise<FundDetail> {
  const fund = await fundOr404(owner, fundId)
  if (!isOpen(fund)) throw notCollecting()
  const at = stamp(now)
  try {
    await transact([
      fundStatusUpdate(owner, fundId, OPEN, demo ? { status: 'deadline_missed', deadline: at } : { status: 'deadline_missed' }),
      feedPut(
        owner,
        fundId,
        'deadline_missed',
        `Đã hết hạn khi mới góp được ${vnd(fund.collected)} / ${vnd(fund.targetAmount)}. ${fund.organizerName} chọn cách xử lý nhé.`,
        at,
      ),
      notifPut(owner, {
        type: 'group',
        title: `Quỹ "${fund.title}" đã hết hạn`,
        body: `Mới góp ${vnd(fund.collected)} / ${vnd(fund.targetAmount)}. Gia hạn, mua phương án rẻ hơn hoặc hoàn tiền cho mọi người?`,
        link: `/groups/${fundId}`,
        createdAt: at,
      }),
    ])
  } catch (err) {
    if (err instanceof ConditionFailed) throw notCollecting()
    throw err
  }
  return fundDetail(owner, fundId)
}

export async function deadlineAction(
  owner: string,
  fundId: string,
  action: DeadlineAction,
  newDeadline: string | undefined,
  catalog: Product[],
  now = new Date(),
): Promise<FundDetail> {
  const fund = await fundOr404(owner, fundId)
  if (fund.status !== 'deadline_missed') throw new HttpError(409, 'not_missed', 'The deadline has not been missed')
  const at = stamp(now)
  const failed = (err: unknown) => {
    if (err instanceof ConditionFailed) throw new HttpError(409, 'not_missed', 'Someone already chose for this fund')
    throw err
  }

  if (action === 'extend') {
    const { timeOffsetDays } = await repo.getStoredProfile(owner)
    const today = userToday(timeOffsetDays, now)
    const date = newDeadline && /^\d{4}-\d{2}-\d{2}/.test(newDeadline) && newDeadline.slice(0, 10) > today ? newDeadline.slice(0, 10) : addDays(today, 2)
    const deadline = deadlineAt(date)
    await transact([
      fundStatusUpdate(owner, fundId, ['deadline_missed'], { status: 'extended', deadline, deadlineAction: 'extend' }),
      feedPut(owner, fundId, 'extended', `Đã gia hạn đến 17:00 ngày ${date.slice(8)}/${date.slice(5, 7)}`, at),
      jobPut(owner, deadlineJob({ id: fundId, deadline }, at)),
    ]).catch(failed)
    return fundDetail(owner, fundId)
  }

  if (action === 'downgrade') {
    const vouchers = await vouchersFor(owner, now)
    const price = (items: OrderItem[]) => {
      const cart = cartFromCatalog(items, catalog, true)
      return 'unknown' in cart ? undefined : quoteOrder(cart, vouchers, undefined, now)
    }
    const pick = downgradePick(fund.giftPlan.items, fund.collected, price)
    if (!pick) throw new HttpError(409, 'nothing_affordable', 'No item of the plan fits what was collected')
    // The slot fee can't push it over: placeFundOrder re-checks against the collected amount
    const placed = await placeFundOrder(
      owner,
      fund,
      [pick.item],
      {
        from: 'deadline_missed',
        to: 'downgraded',
        limit: fund.collected,
        set: { deadlineAction: 'downgrade' },
        feed: (total) => `Đã đặt phương án rẻ hơn: ${pick.item.name} ${vnd(total)}`,
      },
      catalog,
      now,
    ).catch(failed)
    if (!('order' in placed))
      throw new HttpError(409, 'nothing_affordable', 'noDelivery' in placed ? 'No delivery to this person' : 'Over what was collected')
    await refundSurplus(owner, fundId, fund.collected - placed.total, now)
    return fundDetail(owner, fundId)
  }

  // refund everyone: the status change commits with the money, so a failure leaves the fund to choose again
  await giveBack(owner, fund, fund.collected, 'all', now, [
    fundStatusUpdate(owner, fundId, ['deadline_missed'], { status: 'refunded', deadlineAction: 'refund' }),
  ]).catch(failed)
  return fundDetail(owner, fundId)
}
