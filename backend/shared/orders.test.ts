import { describe, expect, it } from 'vitest'
import type { DeliverySlot, Order, Voucher } from '../../src/shared/contracts'
import { catalog, voucherDefs } from '../seed/catalog'
import {
  InvalidTransition,
  afterPayment,
  buildPendingOrder,
  buildTransferOrder,
  capCheck,
  cartFromCatalog,
  deliveryJob,
  deliverySchedule,
  dueChanges,
  nextDeliveryRun,
  orderFingerprint,
  quoteOrder,
  transition,
  verifyQuote,
} from './orders'
import { isDue, jobPut } from './jobs'

const NOW = new Date('2026-11-28T03:00:00Z') // 10:00 in Vietnam
const TODAY = '2026-11-28'
const v = (code: string, expiresAt = '2026-12-31T16:59:00Z'): Voucher => {
  const { expiresInDays: _d, ...def } = voucherDefs.find((x) => x.code === code)!
  return { ...def, id: `v-${code.toLowerCase()}`, expiresAt }
}
const khoi = ['TRA15', 'FREESHIP20', 'BDAY50', 'CAKE10'].map((c) => v(c))
const evening: DeliverySlot = {
  slotId: 'slot-2026-11-30-1800',
  date: '2026-11-30',
  from: '18:00',
  to: '20:00',
  fee: 15_000,
}
const morning: DeliverySlot = { slotId: 'slot-2026-11-30-0900', date: '2026-11-30', from: '09:00', to: '11:00', fee: 0 }

function pendingOrder(over: Partial<Order> = {}): Order {
  const cart = cartFromCatalog([{ productId: 'p-tea-set' }], catalog)
  if ('unknown' in cart) throw new Error('seed changed')
  const q = quoteOrder(cart, khoi, over.deliverySlot ?? morning, NOW)
  return {
    id: 'ord-t',
    type: 'gift',
    recipientId: 'r-me',
    items: cart.items.map(({ productId, name, price, quantity }) => ({ productId, name, price, quantity })),
    voucherIds: q.voucherIds,
    subtotal: q.subtotal,
    discount: q.discount,
    shipping: q.shipping,
    total: q.total,
    status: 'pending_approval',
    statusHistory: [{ status: 'pending_approval', at: NOW.toISOString() }],
    deliverySlot: morning,
    createdAt: NOW.toISOString(),
    ...over,
  }
}

describe('quoteOrder', () => {
  it('prices from the catalog with the best vouchers, and adds the evening slot fee on top', () => {
    const cart = cartFromCatalog([{ productId: 'p-tea-set' }], catalog)
    if ('unknown' in cart) throw new Error('unknown')
    expect(quoteOrder(cart, khoi, morning, NOW)).toMatchObject({ total: 357_000, shipping: 20_000, saved: 83_000 })
    const q = quoteOrder(cart, khoi, evening, NOW)
    expect(q).toMatchObject({ total: 372_000, shipping: 35_000, voucherIds: ['v-tra15', 'v-freeship20'] })
    expect(q.lines.at(-1)).toEqual({ label: 'Phụ phí khung giờ 18:00–20:00', amount: 15_000 })
  })

  it('reports unknown products and charges no shipping for e-gifts', () => {
    expect(cartFromCatalog([{ productId: 'p-nope' }], catalog)).toEqual({ unknown: ['p-nope'] })
    const cart = cartFromCatalog([{ productId: 'p-egift-books', quantity: 2 }], catalog)
    expect(cart).toMatchObject({ shipping: 0, items: [{ price: 300_000, quantity: 2 }] })
  })
})

describe('verifyQuote (payment re-derives the price)', () => {
  it('accepts an untouched order', () => {
    expect(() => verifyQuote(pendingOrder(), catalog, khoi, TODAY, NOW)).not.toThrow()
  })

  it('rejects a tampered total, an expired voucher and a slot that has passed', () => {
    const code = (f: () => void) => {
      try {
        f()
      } catch (err) {
        return (err as { code?: string }).code
      }
    }
    expect(code(() => verifyQuote(pendingOrder({ total: 1_000 }), catalog, khoi, TODAY, NOW))).toBe('price_changed')
    const expired = khoi.map((x) => (x.code === 'TRA15' ? v('TRA15', '2026-11-27T16:59:00Z') : x))
    expect(code(() => verifyQuote(pendingOrder(), catalog, expired, TODAY, NOW))).toBe('price_changed')
    // Same-day delivery isn't offered, so a slot on "today" (after a time-machine jump) can't be paid for
    expect(code(() => verifyQuote(pendingOrder(), catalog, khoi, '2026-11-30', NOW))).toBe('slot_unavailable')
  })
})

describe('order state machine', () => {
  it('books a parcel and delivers an e-gift right after payment', () => {
    expect(afterPayment(pendingOrder(), 'T').status).toBe('scheduled')
    const eGift = afterPayment(pendingOrder({ deliverySlot: undefined }), 'T')
    expect(eGift.status).toBe('delivered')
    expect(eGift.statusHistory.map((h) => h.status)).toEqual(['pending_approval', 'paid', 'delivered'])
  })

  it('refuses steps the machine does not allow', () => {
    expect(() => transition(pendingOrder(), [{ status: 'delivered', at: 'T' }])).toThrow(InvalidTransition)
    const paid = afterPayment(pendingOrder(), 'T')
    expect(() => transition(paid, [{ status: 'cancelled', at: 'T' }])).toThrow(InvalidTransition)
  })

  it('moves a booked parcel along the courier schedule, in the user’s shifted clock', () => {
    const o = { ...pendingOrder(), ...afterPayment(pendingOrder(), NOW.toISOString()) }
    expect(deliverySchedule(morning, 0)).toEqual({
      out: '2026-11-30T01:10:00.000Z', // 08:10 in Vietnam
      delivered: '2026-11-30T03:25:00.000Z', // 10:25
    })
    expect(dueChanges(o, NOW, 0)).toEqual([])
    expect(dueChanges(o, new Date('2026-11-30T02:00:00Z'), 0)).toEqual([
      { status: 'out_for_delivery', at: '2026-11-30T01:10:00.000Z' },
    ])
    expect(dueChanges(o, new Date('2026-12-01T00:00:00Z'), 0).map((c) => c.status)).toEqual([
      'out_for_delivery',
      'delivered',
    ])
    // Two days ahead in the time machine, the 30/11 slot is already done on the real 28/11 at noon
    expect(dueChanges(o, new Date('2026-11-28T05:00:00Z'), 2).map((c) => c.status)).toEqual([
      'out_for_delivery',
      'delivered',
    ])
    expect(transition(o, dueChanges(o, new Date('2026-12-01T00:00:00Z'), 0)).status).toBe('delivered')
  })
})

describe('delivery jobs (worker, B2.7)', () => {
  const booked = { ...pendingOrder(), ...afterPayment(pendingOrder(), NOW.toISOString()) }

  it('books one job per parcel, due when the courier leaves, and none for an e-gift', () => {
    const job = deliveryJob(booked, NOW.toISOString())!
    expect(job).toMatchObject({ id: 'j-deliv-ord-t', runAt: '2026-11-30T01:10:00.000Z', status: 'pending' })
    expect(jobPut('khoi', job).Put?.Item).toMatchObject({ gsi1pk: 'JOB#pending', gsi1sk: job.runAt, owner: 'khoi' })
    expect(deliveryJob(pendingOrder({ deliverySlot: undefined }), 'T')).toBeUndefined()
  })

  it('is due on the owner’s shifted clock', () => {
    const job = deliveryJob(booked, NOW.toISOString())!
    expect(isDue(job, NOW, 0)).toBe(false)
    expect(isDue(job, NOW, 2)).toBe(true) // two days ahead in the time machine
    expect(isDue(job, new Date('2026-11-30T01:10:00Z'), 0)).toBe(true)
  })

  it('runs again at arrival, then finishes', () => {
    expect(nextDeliveryRun(booked)).toEqual({ runAt: '2026-11-30T03:25:00.000Z' })
    expect(nextDeliveryRun({ ...booked, status: 'out_for_delivery' })).toEqual({ runAt: '2026-11-30T03:25:00.000Z' })
    expect(nextDeliveryRun({ ...booked, status: 'delivered' })).toEqual({ done: true })
    expect(nextDeliveryRun(undefined)).toEqual({ done: true })
  })
})

describe('pending orders (request_approval, B2.4)', () => {
  const profile = { txnCap: 2_000_000, monthlyCap: 5_000_000, monthSpent: 0, walletBalance: 5_000_000 }

  it('checks the caps in the same order as the payment', () => {
    expect(capCheck(357_000, profile)).toEqual({ withinCap: true })
    expect(capCheck(3_200_000, profile)).toMatchObject({ withinCap: false, code: 'over_txn_cap' })
    expect(capCheck(900_000, { ...profile, monthSpent: 4_500_000 })).toMatchObject({
      withinCap: false,
      code: 'over_monthly_cap',
      capReason: expect.stringContaining('500.000₫'),
    })
    expect(capCheck(900_000, { ...profile, walletBalance: 100_000 })).toMatchObject({ code: 'insufficient_funds' })
  })

  it('gives the same fingerprint for the same cart in any order, a different one when anything changes', () => {
    const a = orderFingerprint({ items: [{ productId: 'p1' }, { productId: 'p2', quantity: 2 }], recipientId: 'r-me' })
    const b = orderFingerprint({ items: [{ productId: 'p2', quantity: 2 }, { productId: 'p1', quantity: 1 }], recipientId: 'r-me' })
    expect(a).toBe(b)
    expect(orderFingerprint({ items: [{ productId: 'p1' }], recipientId: 'r-me', slotId: 's1' })).not.toBe(
      orderFingerprint({ items: [{ productId: 'p1' }], recipientId: 'r-me', slotId: 's2' }),
    )
  })

  it('builds an order that payment accepts unchanged', () => {
    const cart = cartFromCatalog([{ productId: 'p-tea-set' }], catalog)
    if ('unknown' in cart) throw new Error('seed changed')
    const quote = quoteOrder(cart, khoi, evening, NOW)
    const order = buildPendingOrder({ id: 'ord-x', cart, quote, recipientId: 'r-me', slot: evening, cardId: 'card-1', at: 'T' })
    expect(order).toMatchObject({ status: 'pending_approval', total: 372_000, cardId: 'card-1', deliverySlot: evening })
    expect(order.fingerprint).toContain('slot-2026-11-30-1800')
    expect(() => verifyQuote(order, catalog, khoi, TODAY, NOW)).not.toThrow()
  })
})

describe('card + money transfer (B4.6)', () => {
  const t = buildTransferOrder({ id: 'ord-tr', recipientId: 'r-vy', amount: 500_000, cardId: 'card-1', at: 'T' })

  it('is priced by its amount alone and passes the payment re-check', () => {
    expect(t).toMatchObject({ type: 'transfer', items: [], total: 500_000, transferAmount: 500_000, shipping: 0 })
    expect(() => verifyQuote(t, catalog, khoi, TODAY, NOW)).not.toThrow()
    expect(() => verifyQuote({ ...t, total: 1 }, catalog, khoi, TODAY, NOW)).toThrow()
  })

  it('arrives with its card as soon as it is paid', () => {
    const next = afterPayment(t, 'T')
    expect(next.status).toBe('delivered')
    expect(next.statusHistory.at(-1)?.note).toBe('Money and card sent')
  })

  it('has its own fingerprint, so a gift and a transfer to the same person never merge', () => {
    expect(t.fingerprint).toContain('transfer|')
    expect(t.fingerprint).not.toBe(orderFingerprint({ items: [], recipientId: 'r-vy', cardId: 'card-1' }))
  })
})
