import { describe, expect, it } from 'vitest'
import type { Voucher } from '../../src/shared/contracts'
import { voucherDefs } from '../seed/catalog'
import { optimizeVouchers, type Cart, type CartItem } from './vouchers'

const NOW = new Date('2026-11-28T03:00:00Z')
const v = (code: string, expiresAt = '2026-12-31T16:59:00Z'): Voucher => {
  const { expiresInDays: _d, ...def } = voucherDefs.find((x) => x.code === code)!
  return { ...def, id: `v-${code.toLowerCase()}`, expiresAt }
}
const item = (over: Partial<CartItem> = {}): CartItem => ({
  productId: 'p-tea-set',
  name: 'Bộ trà sen Tây Hồ',
  price: 420_000,
  quantity: 1,
  category: 'tea_coffee',
  merchant: 'Trà Xanh Shop',
  ...over,
})
const tea: Cart = { items: [item()], shipping: 20_000 }
const khoi = ['TRA15', 'FREESHIP20', 'BDAY50', 'CAKE10'].map((c) => v(c))

describe('optimizeVouchers', () => {
  it('picks TRA15 + FREESHIP20 over the non-stackable BDAY50 for Mẹ’s tea set (seed/personas.md)', () => {
    const r = optimizeVouchers(tea, khoi, NOW)
    expect(r.voucherIds).toEqual(['v-tra15', 'v-freeship20'])
    expect(r).toMatchObject({ subtotal: 420_000, shipping: 20_000, saved: 83_000, total: 357_000 })
    expect(r.lines).toEqual([
      { label: 'Bộ trà sen Tây Hồ', amount: 420_000 },
      { label: 'Voucher TRA15 (−15%, tối đa 100k)', amount: -63_000, voucherId: 'v-tra15' },
      { label: 'Phí giao hàng', amount: 20_000 },
      { label: 'Voucher FREESHIP20', amount: -20_000, voucherId: 'v-freeship20' },
    ])
    expect(r.skipped).toEqual([
      { code: 'CAKE10', reason: 'không áp dụng cho món này' },
      { code: 'BDAY50', reason: 'không dùng chung được, kết hợp khác lợi hơn' },
    ])
  })

  it('uses a non-stackable voucher alone when that is cheaper', () => {
    // 450k fashion item: TRA15 doesn't apply, so BDAY50 alone (−50k) beats FREESHIP20 alone (−20k)
    const scarf: Cart = {
      items: [item({ name: 'Khăn lụa', price: 450_000, category: 'fashion', merchant: 'Lụa' })],
      shipping: 20_000,
    }
    const r = optimizeVouchers(scarf, khoi, NOW)
    expect(r.voucherIds).toEqual(['v-bday50'])
    expect(r.total).toBe(420_000)
  })

  it('caps percent vouchers at maxDiscount and counts only scoped items toward min spend', () => {
    const r = optimizeVouchers({ items: [item({ price: 900_000 })], shipping: 0 }, [v('TRA15')], NOW)
    expect(r.saved).toBe(100_000) // 15% would be 135k
    const mixed: Cart = {
      items: [item({ price: 200_000 }), item({ productId: 'x', name: 'Nến', price: 500_000, category: 'cosmetics' })],
      shipping: 0,
    }
    expect(optimizeVouchers(mixed, [v('TRA15')], NOW).skipped).toEqual([{ code: 'TRA15', reason: 'cần đơn từ 300k' }])
  })

  it('skips expired, group-only and shipping vouchers that can’t apply', () => {
    const eGift: Cart = { items: [item({ category: 'egift', price: 1_600_000 })], shipping: 0 }
    const r = optimizeVouchers(eGift, [v('CAKE10', '2026-11-27T16:59:00Z'), v('TEAM100'), v('FREESHIP20')], NOW)
    expect(r.voucherIds).toEqual([])
    expect(r.total).toBe(1_600_000)
    expect(r.skipped.map((s) => s.reason)).toEqual(['hết hạn', 'chỉ cho quà nhóm', 'đơn không có phí giao'])
    expect(optimizeVouchers({ ...eGift, group: true }, [v('TEAM100')], NOW).saved).toBe(100_000)
  })

  it('multiplies by quantity and never discounts more than the eligible amount', () => {
    const r = optimizeVouchers(
      { items: [item({ price: 150_000, quantity: 3 })], shipping: 20_000 },
      [v('TRA15'), v('FREESHIP50')],
      NOW,
    )
    expect(r.subtotal).toBe(450_000)
    expect(r.lines[0].label).toBe('Bộ trà sen Tây Hồ × 3')
    expect(r.voucherIds).toEqual(['v-tra15']) // FREESHIP50 needs 1M
    const tiny = optimizeVouchers(
      { items: [item({ price: 30_000, category: 'cosmetics' })], shipping: 0 },
      [{ ...v('SKIN30'), minSpend: 0 }],
      NOW,
    )
    expect(tiny.total).toBe(0)
  })
})
