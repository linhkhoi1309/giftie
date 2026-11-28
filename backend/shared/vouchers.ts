import type { PriceLine, ProductCategory, Voucher } from '../../src/shared/contracts'

// Voucher optimizer (PLAN.md §4.7). Pure: the agent's optimize_vouchers tool shows the result, and the approval /
// payment code calls it again server-side, so the model's numbers are never the ones charged.
//
// Rules
// - At most one store voucher (percent or fixed) and one shipping voucher (free_ship).
// - A non-stackable voucher is used alone.
// - Scoped vouchers (category / merchant) discount only the matching items, and their min spend counts only those.
// - groupOnly vouchers apply only to group-fund orders. Expired vouchers never apply.
// With a handful of vouchers per user, every valid combination is tried and the lowest total wins.

// Standard courier fee for orders with a physical item (a delivery slot can add its own fee, B2.3)
export const BASE_SHIPPING = 20_000

export interface CartItem {
  productId: string
  name: string
  price: number
  quantity: number
  category: ProductCategory
  merchant: string
}

export interface Cart {
  items: CartItem[]
  shipping: number // 0 when everything is an e-gift
  group?: boolean // a group-fund order (TEAM100)
}

export interface Breakdown {
  lines: PriceLine[]
  subtotal: number
  discount: number // store + shipping discounts, positive
  shipping: number // before the shipping voucher
  total: number
  saved: number
  voucherIds: string[]
  skipped: { code: string; reason: string }[] // why the other vouchers weren't used, for the model and the trace
}

const fmt = (n: number) => (n >= 1000 && n % 1000 === 0 ? `${n / 1000}k` : `${n.toLocaleString('vi-VN')}₫`)

const isStore = (v: Voucher) => v.type !== 'free_ship'

// The items a voucher can discount
function base(v: Voucher, cart: Cart): number {
  return cart.items
    .filter(
      (i) =>
        (!v.scope.category || i.category === v.scope.category) &&
        (!v.scope.merchant || i.merchant === v.scope.merchant),
    )
    .reduce((s, i) => s + i.price * i.quantity, 0)
}

// The discount a voucher gives on its own, or why it can't be used
export function voucherValue(v: Voucher, cart: Cart, now: Date): { amount: number } | { reason: string } {
  if (new Date(v.expiresAt).getTime() < now.getTime()) return { reason: 'hết hạn' }
  if (v.scope.groupOnly && !cart.group) return { reason: 'chỉ cho quà nhóm' }
  if (v.type === 'free_ship') {
    if (cart.shipping <= 0) return { reason: 'đơn không có phí giao' }
    const subtotal = cart.items.reduce((s, i) => s + i.price * i.quantity, 0)
    if (subtotal < v.minSpend) return { reason: `cần đơn từ ${fmt(v.minSpend)}` }
    return { amount: Math.min(v.value, cart.shipping) }
  }
  const b = base(v, cart)
  if (b === 0) return { reason: 'không áp dụng cho món này' }
  if (b < v.minSpend) return { reason: `cần đơn từ ${fmt(v.minSpend)}` }
  const raw = v.type === 'percent' ? Math.floor((b * v.value) / 100) : v.value
  return { amount: Math.min(raw, v.maxDiscount ?? Infinity, b) }
}

function label(v: Voucher): string {
  if (v.type === 'percent')
    return `Voucher ${v.code} (−${v.value}%${v.maxDiscount ? `, tối đa ${fmt(v.maxDiscount)}` : ''})`
  return `Voucher ${v.code}`
}

export function optimizeVouchers(cart: Cart, vouchers: Voucher[], now = new Date()): Breakdown {
  const subtotal = cart.items.reduce((s, i) => s + i.price * i.quantity, 0)
  const skipped: Breakdown['skipped'] = []
  const usable: { v: Voucher; amount: number }[] = []
  for (const v of vouchers) {
    const r = voucherValue(v, cart, now)
    if ('reason' in r) skipped.push({ code: v.code, reason: r.reason })
    else if (r.amount > 0) usable.push({ v, amount: r.amount })
  }

  const stores = [undefined, ...usable.filter((u) => isStore(u.v))]
  const ships = [undefined, ...usable.filter((u) => !isStore(u.v))]
  let best: { picks: { v: Voucher; amount: number }[]; saved: number } = { picks: [], saved: 0 }
  for (const s of stores)
    for (const sh of ships) {
      const picks = [s, sh].filter((x) => x !== undefined)
      if (picks.length > 1 && picks.some((p) => !p.v.stackable)) continue
      const saved = picks.reduce((sum, p) => sum + p.amount, 0)
      // Lower total wins; on a tie, fewer vouchers (keep the others for later)
      if (saved > best.saved || (saved === best.saved && picks.length < best.picks.length)) best = { picks, saved }
    }

  const chosen = new Set(best.picks.map((p) => p.v.id))
  for (const u of usable)
    if (!chosen.has(u.v.id))
      skipped.push({
        code: u.v.code,
        reason: !u.v.stackable ? 'không dùng chung được, kết hợp khác lợi hơn' : 'kết hợp khác lợi hơn',
      })

  const store = best.picks.find((p) => isStore(p.v))
  const ship = best.picks.find((p) => !isStore(p.v))
  const lines: PriceLine[] = [
    ...cart.items.map((i) => ({
      label: i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name,
      amount: i.price * i.quantity,
    })),
    ...(store ? [{ label: label(store.v), amount: -store.amount, voucherId: store.v.id }] : []),
    ...(cart.shipping > 0 ? [{ label: 'Phí giao hàng', amount: cart.shipping }] : []),
    ...(ship ? [{ label: label(ship.v), amount: -ship.amount, voucherId: ship.v.id }] : []),
  ]
  return {
    lines,
    subtotal,
    discount: best.saved,
    shipping: cart.shipping,
    total: subtotal + cart.shipping - best.saved,
    saved: best.saved,
    voucherIds: best.picks.map((p) => p.v.id),
    skipped,
  }
}
