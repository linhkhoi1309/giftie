import type { OfferInput, Partner, PartnerMember, Product, ProductCategory, ReviewStatus, Voucher } from '../../src/shared/contracts'
import { forgetCatalog, loadAllProducts, CATEGORIES } from '../agent/catalog'
import { isAdmin, type AuthUser } from '../shared/auth'
import { deleteItem, getItem, newId, pk, putItem, sk, transact, updateItem } from '../shared/db'
import { isEmail } from '../shared/email'
import { rescheduleOrder, rescheduleSlots, shopAction, shopOverview, type ShopAction } from '../shared/fulfilment'
import { HttpError, notFound } from '../shared/http'
import {
  audit,
  forbidden,
  forgetPartners,
  getMember,
  getPartner,
  listAudit,
  listMembers,
  listOffers,
  listPartners,
  listRedemptions,
  listShopLedger,
  memberKey,
  offerKey,
  partnerKey,
  putMemberWrite,
  putPartnerWrite,
  refundOrder,
  requireShop,
  shopOrders,
  slugify,
  toShopOrder,
  withdraw,
} from '../shared/partners'
import * as repo from '../shared/repo'
import { WINDOWS } from '../shared/slots'
import * as v from '../shared/validate'
import type { Routes } from './router'

// Shop partner portal, the admin's shop management and the user's side of a failed delivery (docs/PARTNERS.md).
// Account and shop access live in DynamoDB (the Lambda role can't call Cognito's admin APIs): a member record
// makes someone a shop's staff, and a `disabled` flag on a profile blocks every call (api/handler.ts).

const AREAS = ['HCM', 'HN', 'DN'] as const
const productKey = (id: string) => ({ pk: pk.catalog, sk: sk('PRODUCT', id) })

const requireAdmin = (user: AuthUser) => {
  if (!isAdmin(user)) throw forbidden()
}

const changed = () => {
  forgetCatalog()
  forgetPartners()
}

// ---------- validation ----------

function productInput(b: Record<string, unknown>, partial: boolean, shopAreas: string[]) {
  const areas = b.deliveryAreas === undefined ? undefined : v.strArray(b.deliveryAreas, 'deliveryAreas', 3, 3)
  if (areas?.some((a) => !shopAreas.includes(a)))
    throw new HttpError(400, 'bad_area', `Your shop delivers to ${shopAreas.join(', ') || 'no area'} only`)
  const stock = b.stock === null ? null : v.optInt(b.stock, 'stock', 0, 100_000)
  const fields = {
    name: partial ? v.optStr(b.name, 'name', 80) : v.str(b.name, 'name', 80),
    category: partial
      ? v.optOneOf(b.category, 'category', CATEGORIES)
      : v.oneOf(b.category, 'category', CATEGORIES as readonly ProductCategory[]),
    description: partial ? v.optStr(b.description, 'description', 600) : v.str(b.description, 'description', 600),
    price: partial ? v.optInt(b.price, 'price', 10_000, 50_000_000) : v.int(b.price, 'price', 10_000, 50_000_000),
    imageUrl: v.optStr(b.imageUrl, 'imageUrl', 500),
    tags: b.tags === undefined ? (partial ? undefined : []) : v.strArray(b.tags, 'tags', 10, 40),
    deliveryAreas: areas ?? (partial ? undefined : []),
  }
  return { fields: Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== undefined)) as Partial<Product>, stock }
}

function offerInput(b: Record<string, unknown>, partial: boolean): Partial<Voucher> {
  const type = partial
    ? v.optOneOf(b.type, 'type', ['percent', 'fixed', 'free_ship'] as const)
    : v.oneOf(b.type, 'type', ['percent', 'fixed', 'free_ship'] as const)
  const value = partial ? v.optInt(b.value, 'value', 1, 5_000_000) : v.int(b.value, 'value', 1, 5_000_000)
  if (type === 'percent' && value !== undefined && value > 90) throw new HttpError(400, 'bad_value', 'A percent voucher is 1–90%')
  const category = v.optOneOf(b.category, 'category', CATEGORIES)
  const fields: Partial<Voucher> & { category?: ProductCategory } = {
    code: partial ? v.optStr(b.code, 'code', 20)?.toUpperCase() : v.str(b.code, 'code', 20).toUpperCase(),
    title: partial ? v.optStr(b.title, 'title', 80) : v.str(b.title, 'title', 80),
    type,
    value,
    maxDiscount: v.optInt(b.maxDiscount, 'maxDiscount', 1_000, 5_000_000),
    minSpend: partial ? v.optInt(b.minSpend, 'minSpend', 0, 50_000_000) : v.int(b.minSpend, 'minSpend', 0, 50_000_000),
    stackable: v.optBool(b.stackable, 'stackable') ?? (partial ? undefined : true),
    startsAt: v.optStr(b.startsAt, 'startsAt', 30),
    expiresAt: partial ? v.optStr(b.expiresAt, 'expiresAt', 30) : v.str(b.expiresAt, 'expiresAt', 30),
    budget: v.optInt(b.budget, 'budget', 10_000, 1_000_000_000),
    usageCap: v.optInt(b.usageCap, 'usageCap', 1, 1_000_000),
    perUserLimit: v.optInt(b.perUserLimit, 'perUserLimit', 1, 100),
    codeOnly: v.optBool(b.codeOnly, 'codeOnly'),
    category,
  }
  // A code handed out (a flyer, a partner) is one use per person unless the shop says otherwise
  if (!partial && fields.codeOnly && fields.perUserLimit === undefined) fields.perUserLimit = 1
  if (fields.code !== undefined && !/^[A-Z0-9]{3,20}$/.test(fields.code))
    throw new HttpError(400, 'bad_code', 'A code is 3–20 letters or digits')
  for (const d of [fields.startsAt, fields.expiresAt])
    if (d && Number.isNaN(Date.parse(d))) throw new HttpError(400, 'bad_date', `${d} is not a date`)
  return Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== undefined))
}

// The voucher's scope follows its owner: a shop's offers only discount that shop's items
const withScope = (o: Partial<Voucher> & { category?: ProductCategory }, shopName?: string): Partial<Voucher> => {
  const { category, ...rest } = o
  return { ...rest, scope: { ...(shopName ? { merchant: shopName } : {}), ...(category ? { category } : {}) } }
}

async function myProduct(partnerId: string, id: string) {
  const p = await getItem<Product>(productKey(id))
  if (!p || p.partnerId !== partnerId) throw notFound()
  return p
}

async function myOffer(partnerId: string, id: string) {
  const o = await getItem<Voucher>(offerKey(id))
  if (!o || o.partnerId !== partnerId) throw notFound()
  return o
}

// draft / rejected / pending → submit; active ↔ paused
function nextReviewStatus(current: ReviewStatus | 'expired' | undefined, action: string | undefined): ReviewStatus | undefined {
  if (action === 'pause' && current === 'active') return 'paused'
  if (action === 'resume' && current === 'paused') return 'active'
  if (action === 'submit' && (current === 'draft' || current === 'rejected')) return 'pending'
  if (action) throw new HttpError(409, 'bad_status', `Can't ${action} from "${current}"`)
  return undefined
}

export const partnerRoutes: Routes = {
  // ================= shop partner portal =================
  'GET /partner/me': async ({ user }) => {
    const { member, shop } = await requireShop(user.userId, { allowSuspended: true })
    return shopOverview(shop.id, member.role)
  },

  'GET /partner/products': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    return (await loadAllProducts()).filter((p) => p.partnerId === shop.id).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  },

  // A new product waits for admin review before users see it
  'POST /partner/products': async ({ user, body }) => {
    const { shop } = await requireShop(user.userId)
    const { fields, stock } = productInput(v.obj(body), false, shop.delivery.areas)
    const p: Product = {
      ...(fields as Product),
      id: newId('p'),
      merchant: shop.name,
      partnerId: shop.id,
      imageUrl: fields.imageUrl ?? '',
      status: 'pending',
      ...(typeof stock === 'number' ? { stock } : {}),
    }
    await putItem(productKey(p.id), 'PRODUCT', p)
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'product.create', target: p.id })
    return p
  },

  // Editing a live product's content waits for review (the live version stays); stock and pause/resume don't
  'PATCH /partner/products/:id': async ({ user, params, body }) => {
    const { shop } = await requireShop(user.userId)
    const p = await myProduct(shop.id, params.id)
    const b = v.obj(body)
    const { fields, stock } = productInput(b, true, shop.delivery.areas)
    const status = nextReviewStatus(p.status, v.optOneOf(b.action, 'action', ['submit', 'pause', 'resume'] as const))
    const content = Object.keys(fields).length > 0
    const live = p.status === 'active' || p.status === 'paused'
    const update: Record<string, unknown> = {
      ...(content && live ? { pending: { ...p.pending, ...fields } } : {}),
      ...(content && !live ? { ...fields, status: 'pending', reviewNote: '' } : {}),
      ...(status ? { status } : {}),
      ...(stock !== undefined ? { stock: stock ?? undefined } : {}),
    }
    if (stock === null) {
      const { stock: _s, ...rest } = p
      await putItem(productKey(p.id), 'PRODUCT', { ...rest, ...update, stock: undefined })
    } else await updateItem(productKey(p.id), update)
    changed()
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: `product.${status ?? 'edit'}`, target: p.id })
    return (await getItem<Product>(productKey(p.id)))!
  },

  'GET /partner/vouchers': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    return (await listOffers()).filter((o) => o.partnerId === shop.id)
  },

  'POST /partner/vouchers': async ({ user, body }) => {
    const { shop } = await requireShop(user.userId)
    const o: Voucher = {
      ...(withScope(offerInput(v.obj(body), false), shop.name) as Voucher),
      id: newId('o'),
      funder: 'shop',
      partnerId: shop.id,
      status: 'pending',
      usedCount: 0,
      discountGiven: 0,
    }
    if ((await listOffers()).some((x) => x.code === o.code)) throw new HttpError(409, 'code_taken', `${o.code} is taken`)
    await putItem(offerKey(o.id), 'OFFER', o)
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'voucher.create', target: o.code })
    return o
  },

  // Changing a voucher's terms sends it back to review
  'PATCH /partner/vouchers/:id': async ({ user, params, body }) => {
    const { shop } = await requireShop(user.userId)
    const o = await myOffer(shop.id, params.id)
    const b = v.obj(body)
    const fields = offerInput(b, true)
    const status = nextReviewStatus(o.status, v.optOneOf(b.action, 'action', ['submit', 'pause', 'resume'] as const))
    const terms = Object.keys(fields).length > 0
    const update: Record<string, unknown> = {
      ...(terms ? { ...withScope({ category: o.scope.category, ...fields }, shop.name), status: 'pending', reviewNote: '' } : {}),
      ...(status && !terms ? { status } : {}),
    }
    const saved = await updateItem<Voucher>(offerKey(o.id), update)
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: `voucher.${status ?? 'edit'}`, target: o.code })
    return saved
  },

  'GET /partner/redemptions': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    return listRedemptions(shop.id)
  },

  'GET /partner/orders': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    const orders = (await shopOrders(shop.id)).filter((o) => o.status !== 'pending_approval' && o.status !== 'cancelled')
    return Promise.all(orders.slice(0, 100).map(toShopOrder))
  },

  'POST /partner/orders/:owner/:id/:action': async ({ user, params, body }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    const action = v.oneOf(params.action, 'action', ['accept', 'out', 'delivered', 'failed', 'reject', 'printed', 'refund'] as const)
    const b = v.obj(body)
    return shopAction(shop.id, user.userId, params.owner, params.id, action as ShopAction, {
      reason: v.optStr(b.reason, 'reason', 200),
      note: v.optStr(b.note, 'note', 200),
      amount: v.optInt(b.amount, 'amount', 1_000, 1_000_000_000),
    })
  },

  'GET /partner/settings': async ({ user }) => (await requireShop(user.userId, { allowSuspended: true })).shop,

  // Delivery areas, windows, lead time and capacity drive the slot picker; owner only
  'PUT /partner/settings': async ({ user, body }) => {
    const { shop } = await requireShop(user.userId, { owner: true })
    const b = v.obj(body)
    const d = v.obj(b.delivery)
    const windows = (Array.isArray(d.windows) ? d.windows : []).slice(0, 6).map((w, i) => {
      const x = v.obj(w)
      const from = v.str(x.from, `windows[${i}].from`, 5)
      const to = v.str(x.to, `windows[${i}].to`, 5)
      if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to) || from >= to)
        throw new HttpError(400, 'bad_window', `Window ${i + 1}: from must be before to (HH:MM)`)
      return { from, to, fee: v.int(x.fee, `windows[${i}].fee`, 0, 500_000) }
    })
    const areas = v.strArray(d.areas, 'areas', 3, 3).filter((a) => (AREAS as readonly string[]).includes(a))
    const saved = await updateItem<Partner>(partnerKey(shop.id), {
      printsCards: v.optBool(b.printsCards, 'printsCards') ?? shop.printsCards,
      autoFulfil: v.optBool(b.autoFulfil, 'autoFulfil') ?? shop.autoFulfil,
      delivery: {
        areas,
        windows: windows.length ? windows : WINDOWS,
        leadDays: v.optInt(d.leadDays, 'leadDays', 1, 14) ?? 1,
        ...(d.capacityPerWindow ? { capacityPerWindow: v.int(d.capacityPerWindow, 'capacityPerWindow', 1, 500) } : {}),
      },
    })
    changed()
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'settings.update', target: shop.id })
    return saved
  },

  'GET /partner/payouts': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { allowSuspended: true })
    return { balance: shop.balance, ledger: await listShopLedger(shop.id) }
  },

  'POST /partner/payouts/withdraw': async ({ user }) => {
    const { shop } = await requireShop(user.userId, { owner: true, allowSuspended: true })
    await withdraw(shop.id)
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'payout.withdraw', target: shop.id })
    const fresh = (await getPartner(shop.id))!
    return { balance: fresh.balance, ledger: await listShopLedger(shop.id) }
  },

  'GET /partner/members': async ({ user }) => listMembers((await requireShop(user.userId, { allowSuspended: true })).shop.id),

  // The owner adds staff by email; they sign up (or in) with that email to join
  'POST /partner/members': async ({ user, body }) => {
    const { shop } = await requireShop(user.userId, { owner: true })
    const email = v.str(v.obj(body).email, 'email', 120).trim().toLowerCase()
    // An email, or a demo username (the demo accounts sign in with one), like the owner of a new shop
    if (!isEmail(email) && !/^[a-z0-9._-]{3,40}$/.test(email)) throw new HttpError(400, 'invalid_email', 'email is not a valid address')
    const other = await getMember(email)
    if (other && other.partnerId !== shop.id) throw new HttpError(409, 'member_elsewhere', 'This person works for another shop')
    await transact([putMemberWrite({ userId: email, partnerId: shop.id, role: 'staff', addedAt: new Date().toISOString() })])
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'member.add', target: email })
    return listMembers(shop.id)
  },

  'DELETE /partner/members/:userId': async ({ user, params }) => {
    const { shop } = await requireShop(user.userId, { owner: true })
    const m = await getMember(params.userId)
    if (!m || m.partnerId !== shop.id) throw notFound()
    if (m.role === 'owner') throw new HttpError(409, 'owner', 'The owner cannot be removed')
    await deleteItem(memberKey(m.userId))
    await audit({ actorId: user.userId, actorRole: 'partner', partnerId: shop.id, action: 'member.remove', target: m.userId })
    return listMembers(shop.id)
  },

  // ================= admin: shops, accounts, review, Giftie vouchers, disputes, audit =================
  'GET /admin/partners': async ({ user }) => {
    requireAdmin(user)
    return (await listPartners()).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  },

  // Creates the shop and makes the owner's email its first member: they sign up with that email to get in
  'POST /admin/partners': async ({ user, body }) => {
    requireAdmin(user)
    const b = v.obj(body)
    const name = v.str(b.name, 'name', 60).trim()
    const ownerEmail = v.str(b.ownerEmail, 'ownerEmail', 120).trim().toLowerCase()
    if (!isEmail(ownerEmail) && !/^[a-z0-9._-]{3,40}$/.test(ownerEmail))
      throw new HttpError(400, 'invalid_email', 'ownerEmail is not a valid address')
    const id = slugify(name) || newId('shop')
    if (await getPartner(id)) throw new HttpError(409, 'shop_exists', `A shop called ${name} exists`)
    if (await getMember(ownerEmail)) throw new HttpError(409, 'member_elsewhere', 'This person already works for a shop')
    const now = new Date().toISOString()
    const shop: Partner = {
      id,
      name,
      category: v.oneOf(b.category, 'category', CATEGORIES as readonly ProductCategory[]),
      ownerEmail,
      status: 'invited',
      commissionPct: v.optInt(b.commissionPct, 'commissionPct', 0, 50),
      printsCards: false,
      autoFulfil: false,
      delivery: { areas: ['HCM'], windows: WINDOWS, leadDays: 1 },
      balance: 0,
      createdAt: now,
    }
    const owner: PartnerMember = { userId: ownerEmail, partnerId: id, role: 'owner', addedAt: now }
    await transact([putPartnerWrite(shop), putMemberWrite(owner)])
    changed()
    await audit({ actorId: user.userId, actorRole: 'admin', partnerId: id, action: 'partner.invite', target: ownerEmail })
    return shop
  },

  // Suspend hides the shop's products and offers within a minute; its open orders stay deliverable
  'PATCH /admin/partners/:id': async ({ user, params, body }) => {
    requireAdmin(user)
    const shop = await getPartner(params.id)
    if (!shop) throw notFound()
    const b = v.obj(body)
    const status = v.optOneOf(b.status, 'status', ['active', 'suspended'] as const)
    const saved = await updateItem<Partner>(partnerKey(shop.id), {
      ...(status ? { status } : {}),
      ...(b.commissionPct === null ? { commissionPct: undefined } : {}),
      ...(typeof b.commissionPct === 'number' ? { commissionPct: v.int(b.commissionPct, 'commissionPct', 0, 50) } : {}),
      ...(v.optBool(b.printsCards, 'printsCards') !== undefined ? { printsCards: b.printsCards } : {}),
      ...(v.optBool(b.autoFulfil, 'autoFulfil') !== undefined ? { autoFulfil: b.autoFulfil } : {}),
    })
    changed()
    await audit({
      actorId: user.userId,
      actorRole: 'admin',
      partnerId: shop.id,
      action: `partner.${status ?? 'update'}`,
      target: shop.id,
      reason: v.optStr(b.reason, 'reason', 200),
    })
    return saved
  },

  // Blocks every API and agent call of the account (api/handler.ts, agent/handler.ts)
  'POST /admin/accounts/:userId/disable': async ({ user, params, body }) => {
    requireAdmin(user)
    if (params.userId === user.userId) throw new HttpError(409, 'self', "You can't disable yourself")
    if (!(await repo.findStoredProfile(params.userId))) throw notFound()
    await repo.updateProfile(params.userId, { disabled: true })
    await audit({ actorId: user.userId, actorRole: 'admin', action: 'account.disable', target: params.userId, reason: v.optStr(v.obj(body).reason, 'reason', 200) })
    return { userId: params.userId, disabled: true }
  },

  'POST /admin/accounts/:userId/enable': async ({ user, params, body }) => {
    requireAdmin(user)
    if (!(await repo.findStoredProfile(params.userId))) throw notFound()
    await repo.updateProfile(params.userId, { disabled: false })
    await audit({ actorId: user.userId, actorRole: 'admin', action: 'account.enable', target: params.userId, reason: v.optStr(v.obj(body).reason, 'reason', 200) })
    return { userId: params.userId, disabled: false }
  },

  // New products, edits of live products, and new or changed vouchers
  'GET /admin/review': async ({ user }) => {
    requireAdmin(user)
    const [products, offers, partners] = await Promise.all([loadAllProducts(), listOffers(), listPartners()])
    return {
      products: products.filter((p) => p.status === 'pending' || p.pending),
      vouchers: offers.filter((o) => o.status === 'pending'),
      partners,
    }
  },

  'POST /admin/review/:kind/:id/approve': async ({ user, params }) => {
    requireAdmin(user)
    if (params.kind === 'product') {
      const p = await getItem<Product>(productKey(params.id))
      if (!p) throw notFound()
      if (p.pending) {
        const { pending, ...live } = p
        await putItem(productKey(p.id), 'PRODUCT', { ...live, ...pending, reviewNote: '' })
      } else await updateItem(productKey(p.id), { status: 'active', reviewNote: '' })
    } else if (params.kind === 'voucher') {
      if (!(await getItem<Voucher>(offerKey(params.id)))) throw notFound()
      await updateItem(offerKey(params.id), { status: 'active', reviewNote: '' })
    } else throw notFound()
    changed()
    await audit({ actorId: user.userId, actorRole: 'admin', action: `${params.kind}.approve`, target: params.id })
    return { ok: true as const }
  },

  'POST /admin/review/:kind/:id/reject': async ({ user, params, body }) => {
    requireAdmin(user)
    const reason = v.str(v.obj(body).reason, 'reason', 300)
    if (params.kind === 'product') {
      const p = await getItem<Product>(productKey(params.id))
      if (!p) throw notFound()
      // A rejected edit drops the edit and keeps the live product; a rejected new product stays hidden
      if (p.pending) {
        const { pending: _p, ...live } = p
        await putItem(productKey(p.id), 'PRODUCT', { ...live, reviewNote: reason })
      } else await updateItem(productKey(p.id), { status: 'rejected', reviewNote: reason })
    } else if (params.kind === 'voucher') {
      if (!(await getItem<Voucher>(offerKey(params.id)))) throw notFound()
      await updateItem(offerKey(params.id), { status: 'rejected', reviewNote: reason })
    } else throw notFound()
    changed()
    await audit({ actorId: user.userId, actorRole: 'admin', action: `${params.kind}.reject`, target: params.id, reason })
    return { ok: true as const }
  },

  'GET /admin/vouchers': async ({ user }) => {
    requireAdmin(user)
    return (await listOffers()).filter((o) => o.funder === 'giftie')
  },

  // Giftie-funded offers are live at once (an admin made them)
  'POST /admin/vouchers': async ({ user, body }) => {
    requireAdmin(user)
    const o: Voucher = {
      ...(withScope(offerInput(v.obj(body) as Record<string, unknown> & Partial<OfferInput>, false)) as Voucher),
      id: newId('o'),
      funder: 'giftie',
      status: 'active',
      usedCount: 0,
      discountGiven: 0,
    }
    if ((await listOffers()).some((x) => x.code === o.code)) throw new HttpError(409, 'code_taken', `${o.code} is taken`)
    await putItem(offerKey(o.id), 'OFFER', o)
    await audit({ actorId: user.userId, actorRole: 'admin', action: 'voucher.create', target: o.code })
    return o
  },

  'PATCH /admin/vouchers/:id': async ({ user, params, body }) => {
    requireAdmin(user)
    const o = await getItem<Voucher>(offerKey(params.id))
    if (!o || o.funder !== 'giftie') throw notFound()
    const b = v.obj(body)
    const fields = offerInput(b, true)
    const status = v.optOneOf(b.status, 'status', ['active', 'paused'] as const)
    const saved = await updateItem<Voucher>(offerKey(o.id), {
      ...(Object.keys(fields).length ? withScope({ category: o.scope.category, ...fields }) : {}),
      ...(status ? { status } : {}),
    })
    await audit({ actorId: user.userId, actorRole: 'admin', action: `voucher.${status ?? 'edit'}`, target: o.code })
    return saved
  },

  // Failed deliveries across every shop, oldest first, for the admin to follow up or refund
  'GET /admin/disputes': async ({ user }) => {
    requireAdmin(user)
    const all = (await Promise.all((await listPartners()).map((p) => shopOrders(p.id)))).flat()
    // Failed deliveries to settle, and delivered orders from the last 60 days a user may still dispute
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString()
    const open = all.filter(
      (o) => o.status === 'failed' || (o.status === 'delivered' && o.createdAt >= since && (o.refundedAmount ?? 0) < o.total),
    )
    return Promise.all(open.map(toShopOrder))
  },

  'POST /admin/refunds': async ({ user, body }) => {
    requireAdmin(user)
    const b = v.obj(body)
    const reason = v.str(b.reason, 'reason', 200)
    // Who gives it back after delivery: the shop (its share, by default) or Giftie (its fault, or goodwill)
    const payer = v.optOneOf(b.payer, 'payer', ['shop', 'giftie'] as const) ?? 'shop'
    const order = await refundOrder(v.str(b.userId, 'userId', 120), v.str(b.orderId, 'orderId', 60), {
      amount: v.optInt(b.amount, 'amount', 1_000, 1_000_000_000),
      reason,
      payer,
    })
    await audit({
      actorId: user.userId,
      actorRole: 'admin',
      partnerId: order.partnerId,
      // Who actually paid: the shop or Giftie after delivery; before it, the money Giftie still held
      action: `order.refund.${order.settled ? payer : 'held'}`,
      target: `${b.userId}/${b.orderId}`,
      reason,
    })
    return order
  },

  'GET /admin/audit': async ({ user }) => {
    requireAdmin(user)
    return listAudit()
  },

  // ================= the user's answer to a failed delivery =================
  'GET /orders/:id/slots': ({ user, params }) => rescheduleSlots(user.userId, params.id),

  // The customer's choices go in the audit log too, so a dispute shows the whole story
  'POST /orders/:id/reschedule': async ({ user, params, body }) => {
    const slotId = v.str(v.obj(body).slotId, 'slotId', 40)
    const order = await rescheduleOrder(user.userId, params.id, slotId)
    await audit({ actorId: user.userId, actorRole: 'user', partnerId: order.partnerId, action: 'order.reschedule', target: `${user.userId}/${order.id}`, reason: slotId })
    return order
  },

  'POST /orders/:id/refund': async ({ user, params }) => {
    const order = await repo.getOrder(user.userId, params.id)
    if (!order) throw notFound()
    if (order.status !== 'failed') throw new HttpError(409, 'bad_status', 'Only a failed delivery can be refunded here')
    const reason = 'Giao không thành công, bạn chọn hoàn tiền'
    const done = await refundOrder(user.userId, order.id, { reason })
    await audit({ actorId: user.userId, actorRole: 'user', partnerId: order.partnerId, action: 'order.refund', target: `${user.userId}/${order.id}`, reason })
    return done
  },
}

// Members and their shop, for GET /me
export async function partnerOf(userId: string) {
  const m = await getMember(userId)
  if (!m) return undefined
  const shop = await getPartner(m.partnerId)
  return shop ? { id: shop.id, name: shop.name, role: m.role } : undefined
}

export { getMember }
