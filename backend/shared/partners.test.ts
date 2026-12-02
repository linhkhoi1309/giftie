import { describe, expect, it } from 'vitest'
import type { Order, Partner, Product, Voucher } from '../../src/shared/contracts'
import { catalog, seedOffers, seedPartners } from '../seed/catalog'
import { afterPayment, dueChanges, transition } from './orders'
import {
  acceptDeadline,
  commissionPct,
  settlement,
  shopOf,
  slugify,
  usableOffers,
  usesByVoucher,
  visibleProducts,
  voucherDiscounts,
  voucherState,
} from './partners'
import { item, strip } from './db'
import { findSlot, slotsFor } from './slots'

const shop = (over: Partial<Partner> = {}): Partner => ({
  id: 'bep-banh-may',
  name: 'Bếp Bánh Mây',
  category: 'cakes',
  ownerEmail: '',
  status: 'active',
  printsCards: false,
  autoFulfil: true,
  delivery: { areas: ['HCM'], windows: [{ from: '10:00', to: '12:00', fee: 0 }], leadDays: 1 },
  balance: 0,
  createdAt: '2026-12-01T00:00:00Z',
  ...over,
})

describe('commission and settlement (docs/PARTNERS.md §9.1)', () => {
  it('uses the category rate unless the shop has its own', () => {
    expect(commissionPct(undefined, 'cakes')).toBe(12)
    expect(commissionPct(undefined, 'egift')).toBe(8)
    expect(commissionPct(undefined, 'experiences')).toBe(15)
    expect(commissionPct({ commissionPct: 5 }, 'cakes')).toBe(5)
  })

  it('works the doc example: 500k cake, 50k shop voucher, 20k delivery → shop gets 416k', () => {
    const order = {
      subtotal: 500_000,
      shipping: 20_000,
      items: [],
      voucherDiscounts: [{ voucherId: 'o-1', amount: 50_000, funder: 'shop' as const, free_ship: false }],
    }
    expect(settlement(order, undefined, 'cakes')).toEqual({ base: 450_000, commission: 54_000, shopNet: 416_000, giftieCost: 0 })
  })

  it('charges commission before a Giftie voucher, so Giftie pays for it: paid + Giftie cost = shop + commission', () => {
    const order = {
      subtotal: 500_000,
      shipping: 20_000,
      items: [],
      voucherDiscounts: [
        { voucherId: 'v-bday50', amount: 50_000, funder: 'giftie' as const, free_ship: false },
        { voucherId: 'v-freeship20', amount: 20_000, funder: 'giftie' as const, free_ship: true },
      ],
    }
    const s = settlement(order, undefined, 'cakes')
    const paid = 500_000 + 20_000 - 70_000
    expect(s).toMatchObject({ base: 500_000, commission: 60_000, shopNet: 460_000, giftieCost: 70_000 })
    expect(paid + s.giftieCost).toBe(s.shopNet + s.commission)
  })

  it("splits a price's vouchers by who funds them", () => {
    const offers: Voucher[] = seedOffers(new Date('2026-12-03T00:00:00Z'))
    const lines = [
      { label: 'Hoa', amount: 500_000 },
      { label: 'HOA10', amount: -50_000, voucherId: 'o-hoa10' },
      { label: 'Phí giao', amount: 20_000 },
      { label: 'FREESHIP', amount: -20_000, voucherId: 'v-freeship20' },
    ]
    const own: Voucher = { ...offers[1], id: 'v-freeship20', funder: undefined, type: 'free_ship' }
    expect(voucherDiscounts(lines, [...offers, own])).toEqual([
      { voucherId: 'o-hoa10', amount: 50_000, funder: 'shop', free_ship: false },
      { voucherId: 'v-freeship20', amount: 20_000, funder: 'giftie', free_ship: true },
    ])
  })
})

describe('what users see', () => {
  const products: Product[] = [
    { id: 'a', merchant: 'Bếp Bánh Mây', partnerId: 'bep-banh-may', status: 'active', category: 'cakes', name: 'A', description: '', price: 1, imageUrl: '', tags: [], deliveryAreas: ['HCM', 'HN'] },
    { id: 'b', merchant: 'Bếp Bánh Mây', partnerId: 'bep-banh-may', status: 'pending', category: 'cakes', name: 'B', description: '', price: 1, imageUrl: '', tags: [], deliveryAreas: ['HCM'] },
    { id: 'c', merchant: 'Khác', partnerId: 'khac', status: 'active', category: 'cakes', name: 'C', description: '', price: 1, imageUrl: '', tags: [], deliveryAreas: ['HCM'] },
  ]

  it('shows only active products of active shops, delivered where the shop delivers', () => {
    const shown = visibleProducts(products, [shop(), shop({ id: 'khac', status: 'suspended' })])
    expect(shown.map((p) => p.id)).toEqual(['a'])
    expect(shown[0].deliveryAreas).toEqual(['HCM'])
  })

  it('keeps one shop per order', () => {
    expect(shopOf(['a', 'b'], products)).toEqual({ partnerId: 'bep-banh-may' })
    expect(shopOf(['a', 'c'], products)).toEqual({ mixed: ['Bếp Bánh Mây', 'Khác'] })
  })

  it('offers only live offers within budget, cap and the per-user limit, from active shops', () => {
    const now = new Date('2026-12-03T00:00:00Z')
    const [hoa, xmas] = seedOffers(now)
    const shops = [shop({ id: 'hoa-moc-lan' })]
    expect(usableOffers([hoa, xmas], shops, new Map(), now).map((v) => v.code)).toEqual(['HOA10', 'GIFTIEXMAS'])
    expect(usableOffers([hoa], shops, new Map([['o-hoa10', 1]]), now)).toEqual([]) // used once already
    expect(usableOffers([{ ...hoa, discountGiven: 2_000_000 }], shops, new Map(), now)).toEqual([]) // budget spent
    expect(usableOffers([hoa], [shop({ id: 'hoa-moc-lan', status: 'suspended' })], new Map(), now)).toEqual([])
    expect(usableOffers([{ ...xmas, status: 'paused' }], shops, new Map(), now)).toEqual([])
  })

  it('tells the Wallet why a voucher cannot be used, instead of hiding it', () => {
    const now = new Date('2026-12-03T00:00:00Z')
    const [hoa, xmas, code] = seedOffers(now)
    const active = new Set(['hoa-moc-lan'])
    const none = new Map<string, number>()
    const state = (v: Voucher, used = none, shops = active) => voucherState(v, shops, used, now)
    expect(state(hoa)).toBe('usable')
    expect(state(hoa, new Map([['o-hoa10', 1]]))).toBe('used')
    expect(state({ ...xmas, expiresAt: '2026-12-01T00:00:00Z' })).toBe('expired')
    expect(state({ ...xmas, status: 'paused' })).toBe('paused')
    expect(state(hoa, none, new Set())).toBe('paused') // shop suspended
    expect(state({ ...xmas, startsAt: '2026-12-10T00:00:00Z' })).toBe('upcoming')
    expect(state({ ...xmas, usedCount: 5, usageCap: 5 })).toBe('soldOut')
    expect(state({ ...hoa, status: 'pending' })).toBeUndefined() // a shop's offer under review is never shown
    // A user's own voucher has no review status
    expect(state({ ...hoa, funder: undefined, status: undefined, partnerId: undefined })).toBe('usable')
    // The seed's code-only voucher is one use per person
    expect(code).toMatchObject({ code: 'GIFTIE50', codeOnly: true, perUserLimit: 1 })
  })

  it('counts a voucher as used only by orders that went ahead', () => {
    const used = usesByVoucher([
      { status: 'delivered', voucherIds: ['a', 'b'] },
      { status: 'scheduled', voucherIds: ['a'] },
      { status: 'pending_approval', voucherIds: ['a'] },
      { status: 'cancelled', voucherIds: ['b'] },
      { status: 'refunded', voucherIds: ['b'] },
    ])
    expect(Object.fromEntries(used)).toEqual({ a: 2, b: 1 })
  })
})

describe('delivery by the shop (docs/PARTNERS.md §3.4–3.5)', () => {
  it("offers the shop's own windows and lead time, and prices a slot by them", () => {
    const windows = [{ from: '08:00', to: '10:00', fee: 5_000 }]
    const slots = slotsFor('2026-12-03', undefined, windows, 2)
    expect(slots.map((s) => s.slotId)).toEqual(['slot-2026-12-05-0800', 'slot-2026-12-06-0800'])
    expect(findSlot('slot-2026-12-05-0800', '2026-12-03', windows)?.fee).toBe(5_000)
    expect(findSlot('slot-2026-12-05-0900', '2026-12-03', windows)).toBeUndefined()
  })

  it('waits for the shop to accept a parcel, and the demo courier leaves it alone', () => {
    const order = {
      status: 'pending_approval',
      statusHistory: [],
      autoFulfil: false,
      deliverySlot: { slotId: 'slot-2026-12-05-0900', date: '2026-12-05', from: '09:00', to: '11:00', fee: 0 },
    } as unknown as Order
    const paid = afterPayment(order, '2026-12-03T00:00:00Z')
    expect(paid.status).toBe('paid')
    expect(dueChanges({ ...order, ...paid, status: 'scheduled' }, new Date('2026-12-10T00:00:00Z'), 0)).toEqual([])
    const auto = afterPayment({ ...order, autoFulfil: true }, '2026-12-03T00:00:00Z')
    expect(auto.status).toBe('scheduled')
  })

  it('lets a failed delivery be rescheduled or refunded, and nothing else', () => {
    const failed = { status: 'failed', statusHistory: [] } as unknown as Order
    expect(transition(failed, [{ status: 'scheduled', at: 'x' }]).status).toBe('scheduled')
    expect(transition(failed, [{ status: 'refunded', at: 'x' }]).status).toBe('refunded')
    expect(() => transition(failed, [{ status: 'delivered', at: 'x' }])).toThrow()
  })

  it('gives the shop 30 minutes, and at least 2 hours before the slot starts', () => {
    const now = new Date('2026-12-03T00:00:00Z')
    expect(acceptDeadline('2026-12-04T02:00:00Z', now)).toBe('2026-12-03T00:30:00.000Z')
    expect(acceptDeadline('2026-12-03T02:20:00Z', now)).toBe('2026-12-03T00:20:00.000Z')
  })
})

describe('seed shops', () => {
  it('makes one active shop per merchant, the demo shop manual with printed cards', () => {
    const { partners, members } = seedPartners('2026-12-03T00:00:00Z')
    expect(partners.length).toBe(new Set(catalog.map((p) => p.merchant)).size)
    expect(catalog.every((p) => partners.some((s) => s.id === p.partnerId))).toBe(true)
    const hoa = partners.find((p) => p.id === 'hoa-moc-lan')!
    expect(hoa).toMatchObject({ autoFulfil: false, printsCards: true, status: 'active' })
    expect(members).toEqual([
      expect.objectContaining({ userId: 'hoamoclan', partnerId: 'hoa-moc-lan', role: 'owner' }),
      expect.objectContaining({ userId: 'shop@giftie.demo', partnerId: 'hoa-moc-lan', role: 'owner' }), // the judge login
    ])
    expect(partners.every((p) => !p.delivery.areas.includes('DN'))).toBe(true) // Đà Nẵng: e-gifts only
    expect(slugify('Hoa Mộc Lan')).toBe('hoa-moc-lan')
  })
})

describe('offers survive the database layer', () => {
  // Regression: `owner` is the data layer's own attribute (dropped by strip, overwritten by item), so a voucher's
  // funding lived in a field that never came back and every shop voucher was booked as Giftie's
  it("keeps who funds an offer through item() and strip()", () => {
    const [hoa, xmas] = seedOffers(new Date('2026-12-03T00:00:00Z'))
    const back = [hoa, xmas].map((v) => strip<Voucher>(item({ pk: 'CATALOG', sk: `OFFER#${v.id}` }, 'OFFER', v)))
    expect(back.map((v) => v.funder)).toEqual(['shop', 'giftie'])
    const lines = [
      { label: 'Hoa', amount: 690_000 },
      { label: 'HOA10', amount: -69_000, voucherId: hoa.id },
    ]
    expect(voucherDiscounts(lines, back)[0]).toMatchObject({ funder: 'shop', amount: 69_000 })
    expect(settlement({ subtotal: 690_000, shipping: 20_000, items: [], voucherDiscounts: voucherDiscounts(lines, back) }, undefined, 'flowers'))
      .toMatchObject({ base: 621_000, commission: 74_520, shopNet: 566_480 })
  })
})
