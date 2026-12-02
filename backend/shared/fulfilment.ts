import type { DeliverySlot, Order, PartnerOverview, ShopOrder, StatusChange } from '../../src/shared/contracts'
import { userToday } from './clock'
import { ConditionFailed, TABLE_NAME, transact, type TransactItem } from './db'
import { HttpError, notFound } from './http'
import { jobPut } from './jobs'
import { deliveryJob, deliverySchedule, transition, InvalidTransition } from './orders'
import {
  audit,
  getPartner,
  notifPut,
  refundOrder,
  settleOrder,
  shopOrders,
  slotLoad,
  toShopOrder,
  windowsFor,
} from './partners'
import * as repo from './repo'
import { findSlot, slotsFor } from './slots'

// The shop's side of an order (docs/PARTNERS.md §3.4) and the user's answer to a failed delivery. Every change
// is a conditional write on the status it read, so the shop, the user and the acceptance deadline can't race.

export type ShopAction = 'accept' | 'out' | 'delivered' | 'failed' | 'reject' | 'printed' | 'refund'

const ddmm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`
const names = (o: Order) => o.items.map((i) => i.name).join(', ')

async function move(
  owner: string,
  order: Order,
  changes: StatusChange[],
  set: Record<string, unknown>,
  also: TransactItem[],
): Promise<Order> {
  let next
  try {
    next = transition(order, changes)
  } catch (err) {
    if (err instanceof InvalidTransition) throw new HttpError(409, 'bad_status', `Not possible from "${order.status}"`)
    throw err
  }
  const fields = { ...set, status: next.status, statusHistory: next.statusHistory }
  const keys = Object.keys(fields)
  await transact([
    {
      Update: {
        TableName: TABLE_NAME,
        Key: repo.orderKey(owner, order.id),
        UpdateExpression: `SET ${keys.map((_, i) => `#f${i} = :f${i}`).join(', ')}`,
        ConditionExpression: '#st = :current',
        ExpressionAttributeNames: { '#st': 'status', ...Object.fromEntries(keys.map((k, i) => [`#f${i}`, k])) },
        ExpressionAttributeValues: { ':current': order.status, ...Object.fromEntries(keys.map((k, i) => [`:f${i}`, fields[k as keyof typeof fields]])) },
      },
    },
    ...also,
  ]).catch((err) => {
    if (err instanceof ConditionFailed) throw new HttpError(409, 'changed', 'The order changed meanwhile: refresh')
    throw err
  })
  return { ...order, ...fields } as Order
}

// A shop member acts on one of its shop's orders
export async function shopAction(
  partnerId: string,
  actor: string,
  owner: string,
  orderId: string,
  action: ShopAction,
  input: { reason?: string; note?: string; amount?: number },
): Promise<ShopOrder> {
  const order = await repo.getOrder(owner, orderId)
  if (!order || order.partnerId !== partnerId) throw notFound()
  const at = new Date().toISOString()
  const shop = order.partnerName ?? 'Cửa hàng'
  const link = `/orders/${order.id}`
  let done: Order
  switch (action) {
    case 'accept':
      done = await move(owner, order, [{ status: 'scheduled', at, note: 'Cửa hàng đã nhận đơn' }], {}, [
        notifPut(owner, {
          type: 'delivery',
          title: `${shop} đã nhận đơn`,
          body: `${names(order)}${order.deliverySlot ? ` · giao ${ddmm(order.deliverySlot.date)}, ${order.deliverySlot.from}–${order.deliverySlot.to}` : ''}`,
          link,
          createdAt: at,
        }),
      ])
      break
    case 'out':
      done = await move(owner, order, [{ status: 'out_for_delivery', at }], {}, [
        notifPut(owner, { type: 'delivery', title: `${shop} đang giao quà`, body: names(order), link, createdAt: at }),
      ])
      break
    case 'delivered':
      done = await move(owner, order, [{ status: 'delivered', at, note: input.note }], input.note ? { deliveredNote: input.note } : {}, [
        notifPut(owner, { type: 'delivery', title: 'Quà đã được giao 🎉', body: `${names(order)}${input.note ? ` · ${input.note}` : ''}`, link, createdAt: at }),
      ])
      await settleOrder(owner, done)
      break
    case 'failed': {
      const reason = input.reason?.trim() || 'Không giao được'
      done = await move(owner, order, [{ status: 'failed', at, note: reason }], { failReason: reason }, [
        notifPut(owner, {
          type: 'delivery',
          title: 'Giao quà chưa thành công',
          body: `${names(order)}: ${reason}. Chọn giao lại hoặc hoàn tiền.`,
          link,
          createdAt: at,
        }),
      ])
      break
    }
    case 'reject':
      if (order.status !== 'paid') throw new HttpError(409, 'bad_status', 'Only a new order can be rejected')
      done = await refundOrder(owner, order.id, { reason: `${shop} không nhận đơn${input.reason ? `: ${input.reason}` : ''}` })
      break
    // After delivery (a wrong or damaged gift…): the shop gives money back from its own wallet, all or part, and
    // Giftie returns its commission on that part (src/lib/refund.ts). Before delivery the shop rejects instead.
    case 'refund': {
      if (!order.settled) throw new HttpError(409, 'bad_status', 'Refund a delivered order; before delivery, reject it')
      const reason = input.reason?.trim()
      if (!reason) throw new HttpError(400, 'reason_required', 'Say why you are refunding')
      done = await refundOrder(owner, order.id, { amount: input.amount, reason: `${shop} hoàn tiền: ${reason}`, payer: 'shop' })
      break
    }
    case 'printed':
      done = await move(owner, order, [], { cardPrintedAt: at }, [])
      break
  }
  await audit({ actorId: actor, actorRole: 'partner', partnerId, action: `order.${action}`, target: `${owner}/${order.id}`, reason: input.reason })
  return toShopOrder({ ...done, owner })
}

// The slots a failed parcel can be rescheduled to: the shop's windows from tomorrow, minus full ones
export async function rescheduleSlots(userId: string, orderId: string): Promise<DeliverySlot[]> {
  const [order, profile] = await Promise.all([repo.getOrder(userId, orderId), repo.getStoredProfile(userId)])
  if (!order?.deliverySlot) throw notFound()
  const shop = order.partnerId ? await getPartner(order.partnerId) : undefined
  const today = userToday(profile.timeOffsetDays)
  const all = slotsFor(today, undefined, windowsFor(shop), shop?.delivery.leadDays ?? 1)
  const cap = shop?.delivery.capacityPerWindow
  if (!cap) return all
  const load = await slotLoad(shop!.id)
  return all.filter((s) => (load.get(s.slotId) ?? 0) < cap)
}

// The user picks a new slot for a failed delivery: back to the shop's schedule (same price)
export async function rescheduleOrder(userId: string, orderId: string, slotId: string): Promise<Order> {
  const [order, profile] = await Promise.all([repo.getOrder(userId, orderId), repo.getStoredProfile(userId)])
  if (!order) throw notFound()
  if (order.status !== 'failed') throw new HttpError(409, 'bad_status', 'Only a failed delivery can be rescheduled')
  const shop = order.partnerId ? await getPartner(order.partnerId) : undefined
  const slot = findSlot(slotId, userToday(profile.timeOffsetDays), windowsFor(shop))
  if (!slot || !(await rescheduleSlots(userId, orderId)).some((s) => s.slotId === slot.slotId))
    throw new HttpError(409, 'slot_unavailable', 'That slot is not available')
  const at = new Date().toISOString()
  const moved = { ...order, deliverySlot: { ...slot, fee: order.deliverySlot?.fee ?? slot.fee } }
  return move(userId, order, [{ status: 'scheduled', at, note: `Giao lại ${ddmm(slot.date)}, ${slot.from}–${slot.to}` }], { deliverySlot: moved.deliverySlot, failReason: '' }, [
    ...(order.autoFulfil !== false
      ? [jobPut(userId, { ...deliveryJob(moved, at)!, id: `j-deliv-${order.id}-${Date.now()}`, runAt: deliverySchedule(slot, profile.timeOffsetDays).out })]
      : []),
  ])
}

// The shop's numbers over 30 days (docs/PARTNERS.md §9.2): accepted in time, delivered on the slot's day, failures
export async function shopOverview(partnerId: string, role: PartnerOverview['role']): Promise<PartnerOverview> {
  const shop = await getPartner(partnerId)
  if (!shop) throw notFound()
  const orders = await shopOrders(partnerId)
  const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const recent = orders.filter((o) => o.createdAt >= since(30) && o.status !== 'pending_approval' && o.status !== 'cancelled')
  const manual = recent.filter((o) => o.autoFulfil === false && o.deliverySlot)
  const decided = manual.filter((o) => o.status !== 'paid')
  const accepted = decided.filter((o) => o.statusHistory.some((h) => h.status === 'scheduled'))
  const delivered = recent.filter((o) => o.status === 'delivered' && o.deliverySlot)
  // Delivered on the first try: no failed attempt before it (slot dates are on each user's shifted clock, so
  // "on the slot's day" can't be compared across users)
  const onTime = delivered.filter((o) => !o.statusHistory.some((h) => h.status === 'failed'))
  const ledger = recent.reduce((s, o) => s + (o.settled?.shopNet ?? 0), 0)
  return {
    partner: shop,
    role,
    stats: {
      orders30d: recent.length,
      acceptRate: decided.length ? Math.round((accepted.length / decided.length) * 100) : 100,
      onTimeRate: delivered.length ? Math.round((onTime.length / delivered.length) * 100) : 100,
      failed7d: orders.filter((o) => o.statusHistory.some((h) => h.status === 'failed' && h.at >= since(7))).length,
      sales30d: ledger,
      waiting: orders.filter((o) => o.status === 'paid').length,
    },
  }
}
