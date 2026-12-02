import { pickThemeBackground, themeFor } from '../../src/lib/cardTheme'
import type { OccasionType, Partner, Product, ShopQuote, ShopSummary, Voucher } from '../../src/shared/contracts'
import { loadCatalog } from '../agent/catalog'
import { requestApproval, type ToolCtx } from '../agent/tools'
import { newId } from '../shared/db'
import { HttpError, notFound } from '../shared/http'
import { cartFromCatalog, quoteOrder } from '../shared/orders'
import { loadPartners, shopOf, slotLoad, vouchersFor, walletVouchers, windowsFor } from '../shared/partners'
import * as repo from '../shared/repo'
import { areaFromAddress, findSlot, slotsFor } from '../shared/slots'
import * as v from '../shared/validate'
import type { Routes } from './router'

// The Shop tab: browse partner shops, their products and deals, and buy without the assistant. Quotes and orders
// run the same code as the assistant (pricing, vouchers, the shop's delivery windows, stock, limits), and the
// order is created as "waiting for your approval", paid with the PIN like any other (docs/PARTNERS.md §5).

const OCCASIONS: OccasionType[] = ['birthday', 'anniversary', 'women_day', 'teacher_day', 'tet', 'wedding', 'farewell', 'thank_you', 'other']

// The vouchers that can apply to a shop's products: its own and Giftie's, minus ones for categories it doesn't sell
// and group-gift-only ones (the Shop buys solo gifts)
const offersFor = (shop: Partner, products: Product[], vouchers: Voucher[]) => {
  const cats = new Set(products.filter((p) => p.partnerId === shop.id).map((p) => p.category))
  return vouchers.filter(
    (x) => (!x.scope.merchant || x.scope.merchant === shop.name) && (!x.scope.category || cats.has(x.scope.category)) && !x.scope.groupOnly,
  )
}

function summary(shop: Partner, products: Product[], vouchers: Voucher[]): ShopSummary {
  const own = products.filter((p) => p.partnerId === shop.id)
  return {
    id: shop.id,
    name: shop.name,
    category: shop.category,
    areas: shop.delivery.areas,
    printsCards: shop.printsCards,
    leadDays: shop.delivery.leadDays,
    productCount: own.length,
    minPrice: Math.min(...own.map((p) => p.price)),
    categories: [...new Set(own.map((p) => p.category))],
    deals: vouchers.filter((x) => x.scope.merchant === shop.name).map((x) => x.title),
  }
}

async function shopsAndProducts(userId: string) {
  const [products, partners, wallet] = await Promise.all([loadCatalog(), loadPartners(), walletVouchers(userId)])
  const vouchers: Voucher[] = wallet.filter((x) => x.state === 'usable')
  const shops = partners.filter((p) => p.status === 'active' && products.some((x) => x.partnerId === p.id))
  return { products, shops, vouchers, wallet }
}

const items = (b: Record<string, unknown>) =>
  (Array.isArray(b.items) ? b.items : []).slice(0, 5).map((x, i) => {
    const o = v.obj(x)
    return { productId: v.str(o.productId, `items[${i}].productId`, 60), quantity: v.optInt(o.quantity, `items[${i}].quantity`, 1, 3) ?? 1 }
  })

// The assistant tool's short outcome, as words for a person instead of the model
const FRIENDLY: Record<string, string> = {
  'người nhận chưa lưu': 'Chọn một người trong danh bạ của bạn',
  'nhiều cửa hàng': 'Mỗi đơn chỉ gồm sản phẩm của một cửa hàng',
  'hết hàng': 'Sản phẩm này vừa hết hàng',
  'chưa có địa chỉ giao': 'Chưa có địa chỉ giao: nhập địa chỉ (kèm thành phố)',
  'không rõ thành phố': 'Ghi rõ thành phố trong địa chỉ (TP.HCM hoặc Hà Nội)',
  'khung giờ đã đầy': 'Khung giờ này đã kín, chọn giờ khác',
  'chưa chọn giờ giao': 'Chọn giờ giao',
}

export const shopRoutes: Routes = {
  // Shops with something to sell, plus every deal the user can use right now
  'GET /shop': async ({ user }) => {
    const { products, shops, vouchers, wallet } = await shopsAndProducts(user.userId)
    return {
      shops: shops.map((s) => summary(s, products, vouchers)).sort((a, b) => b.deals.length - a.deals.length || a.name.localeCompare(b.name, 'vi')),
      // What can be used now, and what this user already used up (shown greyed, so it doesn't just vanish)
      deals: wallet.filter((x) => x.state === 'usable' || x.state === 'used'),
      products: products.map((p) => ({ ...p, shopName: shops.find((s) => s.id === p.partnerId)?.name ?? p.merchant })),
    }
  },

  'GET /shop/:id': async ({ user, params }) => {
    const { products, shops, vouchers } = await shopsAndProducts(user.userId)
    const shop = shops.find((s) => s.id === params.id)
    if (!shop) throw notFound()
    return {
      shop: summary(shop, products, vouchers),
      products: products.filter((p) => p.partnerId === shop.id).sort((a, b) => a.price - b.price),
      offers: offersFor(shop, products, vouchers),
    }
  },

  // Price with the best vouchers, the shop's delivery times for the date, and whether it delivers there
  'POST /shop/quote': async ({ user, body }) => {
    const b = v.obj(body)
    const wanted = items(b)
    const [catalog, profile, vouchers, partners] = await Promise.all([
      loadCatalog(),
      repo.getProfile(user.userId),
      vouchersFor(user.userId),
      loadPartners(),
    ])
    const cart = cartFromCatalog(wanted, catalog)
    if ('unknown' in cart) throw new HttpError(404, 'unknown_product', 'This product is no longer for sale')
    const found = shopOf(wanted.map((i) => i.productId), catalog)
    if ('mixed' in found) throw new HttpError(409, 'mixed_shops', FRIENDLY['nhiều cửa hàng'])
    const shop = partners.find((p) => p.id === found.partnerId)
    const physical = cart.items.some((i) => catalog.find((p) => p.id === i.productId)?.deliveryAreas.length)
    const windows = windowsFor(shop)
    const slotId = v.optStr(b.slotId, 'slotId', 40)
    const slot = physical && slotId ? findSlot(slotId, profile.today, windows, shop?.delivery.leadDays ?? 1) : undefined
    const quote = quoteOrder(cart, vouchers, slot, new Date())

    let slots: ShopQuote['slots'] = []
    let area: string | undefined
    if (physical) {
      const date = v.optStr(b.date, 'date', 10)
      const all = slotsFor(profile.today, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined, windows, shop?.delivery.leadDays ?? 1)
      const cap = shop?.delivery.capacityPerWindow
      const load = cap ? await slotLoad(shop!.id) : undefined
      slots = load ? all.filter((s) => (load.get(s.slotId) ?? 0) < cap!) : all
      const recipientId = v.optStr(b.recipientId, 'recipientId', 60)
      const address = v.optStr(b.address, 'address', 200)?.trim()
      const recipient = recipientId ? await repo.getRecipient(user.userId, recipientId) : undefined
      area = address
        ? areaFromAddress(address)
        : b.deliverTo === 'sender'
          ? profile.address && areaFromAddress(profile.address)
          : recipient?.deliveryArea
    }
    const deliverable = !physical || !area || cart.items.every((i) => catalog.find((p) => p.id === i.productId)?.deliveryAreas.includes(area!))
    return {
      lines: quote.lines,
      total: quote.total,
      saved: quote.saved,
      physical,
      slots,
      area,
      deliverable,
      shopAreas: shop?.delivery.areas ?? [],
    } satisfies ShopQuote
  },

  // Creates the order to approve, exactly as the assistant would, with an optional card the user wrote
  'POST /shop/checkout': async ({ user, body }) => {
    const b = v.obj(body)
    const profile = await repo.getProfile(user.userId)
    const recipientId = v.str(b.recipientId, 'recipientId', 60)
    const message = v.optStr(b.cardMessage, 'cardMessage', 1000)?.trim()
    let cardId: string | undefined
    if (message) {
      const occasionType = v.optOneOf(b.occasionType, 'occasionType', OCCASIONS) ?? 'other'
      cardId = newId('card')
      await repo.putCard(user.userId, {
        id: cardId,
        templateId: pickThemeBackground(themeFor(message, occasionType)),
        message,
        style: 'wishes',
        mode: 'own',
        language: profile.language,
        fromNames: [profile.name],
        publicSlug: newId('c').slice(2),
        recipientId,
        occasionType,
      })
    }
    const ctx: ToolCtx = { userId: user.userId, profile, lang: profile.language, conversationId: '', userMessage: '' }
    const out = await requestApproval.run(
      {
        items: items(b),
        recipientId,
        slotId: v.optStr(b.slotId, 'slotId', 40),
        cardId,
        deliverTo: v.optOneOf(b.deliverTo, 'deliverTo', ['recipient', 'sender'] as const),
        address: v.optStr(b.address, 'address', 200),
      },
      ctx,
    )
    const result = out.result as { orderId?: string; error?: string }
    if (!result.orderId) throw new HttpError(409, 'cannot_order', FRIENDLY[out.summary] ?? out.summary)
    return { orderId: result.orderId }
  },
}
