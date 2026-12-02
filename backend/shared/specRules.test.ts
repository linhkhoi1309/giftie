import { describe, expect, it } from 'vitest'
import type { GroupFund, Order, OrderStatus, Voucher } from '../../src/shared/contracts'
import { refundLeft, refundSplit } from '../../src/lib/refund'
import { capCheck, NEXT_STATUS, transition, InvalidTransition } from './orders'
import { acceptDeadline, payoutSplit, releaseAt, settlement, usesByVoucher, voucherState } from './partners'
import { busyWith } from './people'
import { isWeakPin, validPin } from './pin'
import { monthSpent } from './repo'
import { areaFromAddress, findSlot, slotsFor } from './slots'
import * as v from './validate'
import { optimizeVouchers, voucherValue, type Cart } from './vouchers'

// Rules of docs/SPEC.md §9, one test per rule id: input domains (boundary values), state machines and decision
// tables. The live API tests (infra/test-api.mjs) check the same rules through the deployed routes.

const throws400 = (f: () => unknown) => expect(f).toThrow(expect.objectContaining({ status: 400 }))

describe('§9.2 input domains', () => {
  it('D1 a PIN is exactly 6 digits', () => {
    for (const ok of ['000000', '482913', '999999']) expect(validPin(ok)).toBe(true)
    for (const bad of ['12345', '1234567', '12a456', '', 123456, null, ' 48291'] as unknown[]) expect(validPin(bad)).toBe(false)
  })

  it('D2 a new PIN is not trivial: one repeated digit, or a run up or down', () => {
    for (const weak of ['111111', '000000', '123456', '234567', '987654', '654321', '012345']) expect(isWeakPin(weak)).toBe(true)
    for (const ok of ['482913', '112233', '135790', '121212', '123457']) expect(isWeakPin(ok)).toBe(false)
  })

  it('D3–D9 strings: trimmed, non-empty, at most max characters', () => {
    expect(v.str('  Mẹ  ', 'name', 60)).toBe('Mẹ')
    expect(v.str('x'.repeat(60), 'name', 60)).toHaveLength(60)
    throws400(() => v.str('x'.repeat(61), 'name', 60))
    throws400(() => v.str('   ', 'name', 60))
    throws400(() => v.str(42, 'name', 60))
    expect(v.optStr('', 'notes')).toBeUndefined()
  })

  it('D4 integers: whole numbers within the range, inclusive', () => {
    expect(v.int(0, 'cap', 0, 50_000_000)).toBe(0)
    expect(v.int(50_000_000, 'cap', 0, 50_000_000)).toBe(50_000_000)
    throws400(() => v.int(-1, 'cap', 0, 50_000_000))
    throws400(() => v.int(50_000_001, 'cap', 0, 50_000_000))
    throws400(() => v.int(1.5, 'cap', 0, 50_000_000))
    throws400(() => v.int('100', 'cap', 0, 50_000_000))
  })

  it('D6 dates must be real calendar dates', () => {
    expect(v.isoDate('2028-02-29', 'birthday')).toBe('2028-02-29') // leap year
    for (const bad of ['2026-02-30', '2026-02-29', '2026-13-01', '2026-04-31', '2026-00-10', '30/11/2026', '2026-1-5'])
      throws400(() => v.isoDate(bad, 'birthday'))
  })

  it('D8 lists: at most maxItems, each item a valid string', () => {
    expect(v.strArray(Array(20).fill('trà'), 'interests', 20, 60)).toHaveLength(20)
    throws400(() => v.strArray(Array(21).fill('trà'), 'interests', 20, 60))
    throws400(() => v.strArray(['ok', ''], 'interests', 20, 60))
    throws400(() => v.strArray('trà', 'interests', 20, 60))
  })
})

describe('§9.3.1 order state machine', () => {
  const ALL: OrderStatus[] = ['pending_approval', 'paid', 'scheduled', 'out_for_delivery', 'delivered', 'failed', 'refunded', 'cancelled']
  const ALLOWED: Record<OrderStatus, OrderStatus[]> = {
    pending_approval: ['paid', 'cancelled'],
    paid: ['scheduled', 'delivered', 'refunded'],
    scheduled: ['out_for_delivery', 'delivered', 'failed', 'refunded'],
    out_for_delivery: ['delivered', 'failed', 'refunded'],
    failed: ['scheduled', 'refunded'],
    delivered: ['refunded'],
    refunded: [],
    cancelled: [],
  }

  it('O1 the table matches the spec exactly', () => {
    for (const from of ALL) expect([...NEXT_STATUS[from]].sort(), from).toEqual([...ALLOWED[from]].sort())
  })

  it('O1 every pair: allowed moves pass, all others throw', () => {
    for (const from of ALL)
      for (const to of ALL) {
        const run = () => transition({ status: from, statusHistory: [] }, [{ status: to, at: 't' }])
        if (ALLOWED[from].includes(to)) expect(run().status).toBe(to)
        else expect(run, `${from} → ${to}`).toThrow(InvalidTransition)
      }
  })

  it('O4 statusHistory keeps every change in order', () => {
    const r = transition({ status: 'pending_approval', statusHistory: [] }, [
      { status: 'paid', at: '1' },
      { status: 'scheduled', at: '2' },
    ])
    expect(r.statusHistory.map((h) => h.status)).toEqual(['paid', 'scheduled'])
  })

  it('O3 a manual shop has 30 minutes to accept, ending 2 hours before the slot, never under 5 minutes', () => {
    const now = new Date('2026-12-02T03:00:00Z')
    const min = (iso: string) => (new Date(iso).getTime() - now.getTime()) / 60_000
    expect(min(acceptDeadline(undefined, now))).toBe(30)
    expect(min(acceptDeadline('2026-12-03T02:00:00Z', now))).toBe(30) // slot far away
    expect(min(acceptDeadline('2026-12-02T05:15:00Z', now))).toBe(15) // slot in 2 h 15 → 15 min
    expect(min(acceptDeadline('2026-12-02T04:00:00Z', now))).toBe(5) // slot too close → floor of 5 min
  })
})

describe('§9.4.1 payment caps, checked in order', () => {
  const p = { txnCap: 2_000_000, monthlyCap: 5_000_000, monthSpent: 4_000_000, walletBalance: 1_500_000 }
  const cases: [string, number, Partial<typeof p>, string][] = [
    ['equal to every limit is allowed', 1_000_000, { walletBalance: 1_000_000 }, 'ok'],
    ['over the per-payment cap first', 2_000_001, { monthSpent: 0, walletBalance: 9_000_000 }, 'over_txn_cap'],
    ['then over the monthly cap', 1_000_001, { walletBalance: 9_000_000 }, 'over_monthly_cap'],
    ['monthly cap reached exactly is allowed', 1_000_000, { walletBalance: 9_000_000 }, 'ok'],
    ['then the balance', 1_500_001, { monthSpent: 0 }, 'insufficient_funds'],
    ['all three broken → the first one wins', 9_000_000, {}, 'over_txn_cap'],
  ]
  for (const [name, total, over, want] of cases)
    it(name, () => {
      const r = capCheck(total, { ...p, ...over })
      expect(r.withinCap ? 'ok' : r.code).toBe(want)
    })

  it('monthSpent: payments out minus refunds back, this month only, never below 0', () => {
    const e = (kind: string, amount: number, createdAt: string) => ({ id: createdAt, kind, amount, balanceAfter: 0, createdAt }) as never
    const ledger = [
      e('gift_payment', -500_000, '2026-12-01T03:00:00Z'),
      e('refund', 200_000, '2026-12-01T04:00:00Z'),
      e('topup', 1_000_000, '2026-12-01T05:00:00Z'),
      e('transfer', -300_000, '2026-11-30T03:00:00Z'), // last month
    ]
    expect(monthSpent(ledger, '2026-12-02', 0)).toBe(300_000)
    expect(monthSpent([e('refund', 900_000, '2026-12-01T04:00:00Z')], '2026-12-02', 0)).toBe(0)
  })
})

describe('§9.4.2 voucher combination', () => {
  const NOW = new Date('2026-12-02T03:00:00Z')
  const base = { id: '', title: '', scope: {}, stackable: true, expiresAt: '2027-01-01T00:00:00Z', minSpend: 0 }
  const V = (over: Partial<Voucher>): Voucher => ({ ...base, code: over.id!.toUpperCase(), type: 'fixed', value: 0, ...over }) as Voucher
  const cart = (price: number, shipping = 20_000, category = 'flowers' as const): Cart => ({
    items: [{ productId: 'p', name: 'Hoa', price, quantity: 1, category, merchant: 'Hoa Mộc Lan' }],
    shipping,
  })

  it('percent: floor, capped by maxDiscount and by the base', () => {
    expect(voucherValue(V({ id: 'p10', type: 'percent', value: 10 }), cart(555_555), NOW)).toEqual({ amount: 55_555 })
    expect(voucherValue(V({ id: 'p10', type: 'percent', value: 10, maxDiscount: 30_000 }), cart(555_555), NOW)).toEqual({ amount: 30_000 })
  })

  it('minimum spend: equal is enough, one đồng less is not', () => {
    const f = V({ id: 'f50', value: 50_000, minSpend: 400_000 })
    expect(voucherValue(f, cart(400_000), NOW)).toEqual({ amount: 50_000 })
    expect(voucherValue(f, cart(399_999), NOW)).toHaveProperty('reason')
  })

  it('fixed never discounts more than the items cost', () => {
    expect(voucherValue(V({ id: 'big', value: 900_000 }), cart(300_000), NOW)).toEqual({ amount: 300_000 })
  })

  it('free shipping: only with shipping, never more than it', () => {
    const s = V({ id: 'ship', type: 'free_ship', value: 30_000 })
    expect(voucherValue(s, cart(300_000, 20_000), NOW)).toEqual({ amount: 20_000 })
    expect(voucherValue(s, cart(300_000, 0), NOW)).toHaveProperty('reason')
  })

  it('expired, group-only and out-of-scope vouchers never apply', () => {
    expect(voucherValue(V({ id: 'old', value: 1, expiresAt: '2026-12-01T00:00:00Z' }), cart(1), NOW)).toHaveProperty('reason')
    expect(voucherValue(V({ id: 'grp', value: 1, scope: { groupOnly: true } }), cart(100_000), NOW)).toHaveProperty('reason')
    expect(voucherValue(V({ id: 'tea', value: 1, scope: { category: 'tea_coffee' } }), cart(100_000), NOW)).toHaveProperty('reason')
  })

  it('one store + one shipping voucher; a non-stackable one goes alone; lowest total wins', () => {
    const a = V({ id: 'a', value: 50_000 })
    const b = V({ id: 'b', value: 60_000 })
    const ship = V({ id: 'ship', type: 'free_ship', value: 20_000 })
    expect(optimizeVouchers(cart(500_000), [a, b, ship], NOW).voucherIds.sort()).toEqual(['b', 'ship'])
    const solo = V({ id: 'solo', value: 75_000, stackable: false })
    // solo alone (75k) beats b + ship (80k)? No: 80k saves more, so b + ship
    expect(optimizeVouchers(cart(500_000), [solo, b, ship], NOW).voucherIds.sort()).toEqual(['b', 'ship'])
    const bigSolo = V({ id: 'bigsolo', value: 90_000, stackable: false })
    expect(optimizeVouchers(cart(500_000), [bigSolo, b, ship], NOW).voucherIds).toEqual(['bigsolo'])
  })
})

describe('§9.4.3 voucher state, checked in order', () => {
  const now = new Date('2026-12-02T03:00:00Z')
  const offer: Voucher = {
    id: 'o1', code: 'X', title: '', type: 'fixed', value: 1, minSpend: 0, scope: {}, stackable: true,
    expiresAt: '2027-01-01T00:00:00Z', funder: 'shop', partnerId: 's', status: 'active', perUserLimit: 1,
    usageCap: 10, usedCount: 0, budget: 100_000, discountGiven: 0,
  }
  const shops = new Set(['s'])
  const state = (over: Partial<Voucher>, used = 0, active = shops) => voucherState({ ...offer, ...over }, active, new Map([['o1', used]]), now)
  const table: [string, Partial<Voucher>, number, Set<string>, string | undefined][] = [
    ['draft is hidden', { status: 'draft' }, 0, shops, undefined],
    ['pending is hidden', { status: 'pending' }, 0, shops, undefined],
    ['rejected is hidden', { status: 'rejected' }, 0, shops, undefined],
    ['expired before used', { expiresAt: '2026-12-01T00:00:00Z' }, 1, shops, 'expired'],
    ['used before paused', { status: 'paused' }, 1, shops, 'used'],
    ['paused', { status: 'paused' }, 0, shops, 'paused'],
    ['shop suspended = paused', {}, 0, new Set(), 'paused'],
    ['upcoming', { startsAt: '2026-12-05T00:00:00Z' }, 0, shops, 'upcoming'],
    ['usage cap reached', { usedCount: 10 }, 0, shops, 'soldOut'],
    ['budget spent', { discountGiven: 100_000 }, 0, shops, 'soldOut'],
    ['usable', {}, 0, shops, 'usable'],
    ['a Giftie offer ignores shop status', { funder: 'giftie', partnerId: undefined }, 0, new Set(), 'usable'],
  ]
  for (const [name, over, used, active, want] of table) it(name, () => expect(state(over, used, active)).toBe(want))

  it('a use counts unless the order is waiting, cancelled or refunded', () => {
    const o = (status: OrderStatus) => ({ status, voucherIds: ['o1'] })
    const used = usesByVoucher(['paid', 'scheduled', 'delivered', 'failed', 'pending_approval', 'cancelled', 'refunded'].map((s) => o(s as OrderStatus)))
    expect(used.get('o1')).toBe(4)
  })
})

describe('§9.4.5 delivery eligibility', () => {
  it('the area comes from the city in the address', () => {
    const t: [string, string | undefined][] = [
      ['12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội', 'HN'],
      ['5 Nguyễn Huệ, Q1, TP.HCM', 'HCM'],
      ['Thủ Đức', 'HCM'],
      ['Sài Gòn', 'HCM'],
      ['Hải Châu, Đà Nẵng', 'DN'],
      ['198A Mã Lò, P. Bình Trị Đông', undefined],
    ]
    for (const [a, want] of t) expect(areaFromAddress(a), a).toBe(want)
  })

  it('slots start after the lead time and payment refuses one inside it', () => {
    const today = '2026-12-02'
    expect(slotsFor(today, undefined, undefined, 2).every((s) => s.date >= '2026-12-04')).toBe(true)
    expect(findSlot('slot-2026-12-03-0900', today)).toBeDefined()
    expect(findSlot('slot-2026-12-03-0900', today, undefined, 2)).toBeUndefined()
    expect(findSlot('slot-2026-12-04-0900', today, undefined, 2)).toBeDefined()
    expect(findSlot('slot-2026-12-02-0900', today)).toBeUndefined() // never same-day
    expect(findSlot('slot-2026-12-03-1000', today)).toBeUndefined() // no such window
  })
})

describe('§9.4.6 refunds', () => {
  const settled = { total: 621_000, settled: { shopNet: 566_480, commission: 74_520, at: '' } }
  it('R1 split table', () => {
    expect(refundSplit({ total: 500_000 }, 500_000)).toEqual({ shop: 0, giftie: 500_000 }) // not settled
    expect(refundSplit(settled, 621_000, 'giftie')).toEqual({ shop: 0, giftie: 621_000 })
    expect(refundSplit(settled, 621_000)).toEqual({ shop: 566_480, giftie: 54_520 })
  })
  it('R3 partial refunds never take more than the shop share, and add up to it', () => {
    let o = { ...settled, refundedAmount: 0, refundedByShop: 0 }
    for (const step of [1_000, 99_999, 250_001, 270_000]) {
      const s = refundSplit(o, Math.min(step, refundLeft(o)))
      o = { ...o, refundedAmount: o.refundedAmount + s.shop + s.giftie, refundedByShop: o.refundedByShop + s.shop }
      expect(o.refundedByShop).toBeLessThanOrEqual(566_480)
    }
    expect(o.refundedAmount).toBe(621_000)
    expect(o.refundedByShop).toBe(566_480)
  })
})

describe('§9.4.7 settlement', () => {
  const order = (ds: Order['voucherDiscounts']) => ({ subtotal: 500_000, shipping: 20_000, items: [], voucherDiscounts: ds })
  const table: [string, Order['voucherDiscounts'], { base: number; commission: number; shopNet: number }][] = [
    ['no vouchers', [], { base: 500_000, commission: 60_000, shopNet: 460_000 }],
    ['shop voucher lowers the base', [{ voucherId: 's', amount: 50_000, funder: 'shop', free_ship: false }], { base: 450_000, commission: 54_000, shopNet: 416_000 }],
    ['Giftie voucher does not', [{ voucherId: 'g', amount: 50_000, funder: 'giftie', free_ship: false }], { base: 500_000, commission: 60_000, shopNet: 460_000 }],
    ['shop free shipping comes off its shipping', [{ voucherId: 'f', amount: 20_000, funder: 'shop', free_ship: true }], { base: 500_000, commission: 60_000, shopNet: 440_000 }],
  ]
  for (const [name, ds, want] of table)
    it(name, () => {
      const s = settlement(order(ds), undefined, 'flowers')
      expect(s).toMatchObject(want)
      const paid = 520_000 - (ds ?? []).reduce((t, d) => t + d.amount, 0)
      const giftie = (ds ?? []).filter((d) => d.funder === 'giftie').reduce((t, d) => t + d.amount, 0)
      expect(s.shopNet + s.commission).toBe(paid + giftie) // I4
    })
  it('commission: shop override, else e-gift 8, experiences 15, others 12', () => {
    expect(settlement(order([]), { commissionPct: 5 }, 'flowers').commission).toBe(25_000)
    expect(settlement(order([]), undefined, 'egift').commission).toBe(40_000)
    expect(settlement(order([]), undefined, 'experiences').commission).toBe(75_000)
  })
})

describe('§9.4.10 deleting a person', () => {
  const o = (status: OrderStatus) => ({ recipientId: 'r', status }) as Order
  const f = (status: GroupFund['status']) => ({ recipientId: 'r', status }) as GroupFund
  it('busy while a gift is in progress, including a failed delivery waiting for the user', () => {
    for (const s of ['pending_approval', 'paid', 'scheduled', 'out_for_delivery', 'failed'] as OrderStatus[])
      expect(busyWith('r', [o(s)], []), s).toBe('pending_order')
    for (const s of ['delivered', 'refunded', 'cancelled'] as OrderStatus[]) expect(busyWith('r', [o(s)], []), s).toBeUndefined()
  })
  it('busy while a fund for them is not finished', () => {
    for (const s of ['collecting', 'extended', 'reached', 'deadline_missed'] as GroupFund['status'][]) expect(busyWith('r', [], [f(s)]), s).toBe('open_fund')
    for (const s of ['ordered', 'downgraded', 'refunded'] as GroupFund['status'][]) expect(busyWith('r', [], [f(s)]), s).toBeUndefined()
  })
})

describe('§9.4.11 payout holding period', () => {
  const now = new Date('2026-12-10T00:00:00Z')
  const e = (kind: 'sale' | 'refund' | 'payout', amount: number, orderId?: string, availableAt?: string) =>
    ({ id: `${kind}${amount}`, kind, amount, balanceAfter: 0, orderId, availableAt, createdAt: '' }) as never
  const table: [string, number, unknown[], { held: number; available: number }][] = [
    ['a sale inside its window is held', 500_000, [e('sale', 500_000, 'a', '2026-12-15T00:00:00Z')], { held: 500_000, available: 0 }],
    ['released when the window ends (equal counts as released)', 500_000, [e('sale', 500_000, 'a', '2026-12-10T00:00:00Z')], { held: 0, available: 500_000 }],
    ['a sale from before the holding period is released', 500_000, [e('sale', 500_000, 'a')], { held: 0, available: 500_000 }],
    [
      'a refund of a held order comes out of its held money',
      400_000,
      [e('sale', 500_000, 'a', '2026-12-15T00:00:00Z'), e('refund', -100_000, 'a')],
      { held: 400_000, available: 0 },
    ],
    [
      'a refund of a released order lowers what is available',
      200_000,
      [e('sale', 300_000, 'b', '2026-12-01T00:00:00Z'), e('refund', -100_000, 'b')],
      { held: 0, available: 200_000 },
    ],
    [
      'held never goes below 0 per order',
      -50_000,
      [e('sale', 100_000, 'a', '2026-12-15T00:00:00Z'), e('refund', -150_000, 'a')],
      { held: 0, available: -50_000 },
    ],
    [
      'withdrawals only touch released money',
      500_000,
      [e('sale', 300_000, 'b', '2026-12-01T00:00:00Z'), e('payout', -300_000), e('sale', 500_000, 'a', '2026-12-15T00:00:00Z')],
      { held: 500_000, available: 0 },
    ],
  ]
  for (const [name, balance, ledger, want] of table)
    it(name, () => expect(payoutSplit(balance, ledger as never, now)).toMatchObject(want))

  it('the next release is the earliest held sale', () => {
    const r = payoutSplit(1, [e('sale', 1, 'a', '2026-12-20T00:00:00Z'), e('sale', 1, 'b', '2026-12-12T00:00:00Z')] as never, now)
    expect(r.nextRelease).toBe('2026-12-12T00:00:00Z')
  })
  it('release is 7 days after delivery by default', () => expect(releaseAt('2026-12-02T03:00:00.000Z')).toBe('2026-12-09T03:00:00.000Z'))
})
