import type {
  CardLanguage,
  CardMode,
  CardRefine,
  CardStyle,
  ComposeCardRequest,
  GroupFund,
  Occasion,
  OccasionType,
  Order,
  PublicCard,
  Recipient,
  UserProfile,
} from '../../src/shared/contracts'
import { loadCatalog } from '../agent/catalog'
import { generateText } from '../shared/bedrock'
import { composeCard } from '../shared/cardWriter'
import { ConditionFailed, deleteItem, newId, updateItem } from '../shared/db'
import * as funds from '../shared/funds'
import { HttpError, notFound } from '../shared/http'
import { adminOverview } from '../shared/admin'
import { partnerOf, partnerRoutes } from './partnerRoutes'
import { shopRoutes } from './shopRoutes'
import { isAdmin, type AuthUser } from '../shared/auth'
import { isEmail } from '../shared/email'
import { budgetInsight } from '../shared/insights'
import { CardRejected, writeCheckedCard } from '../shared/moderation'
import { jobKey } from '../shared/jobs'
import { advanceOrders, approveOrder } from '../shared/orders'
import { payments } from '../shared/payment'
import { redeemCode, walletVouchers } from '../shared/partners'
import { checkPin, hasPin, setPin } from '../shared/pin'
import { addPerson, deletePerson, kinshipFor, syncBirthday, type NewPerson } from '../shared/people'
import { createOccasion, reminderJobId } from '../shared/reminders'
import * as repo from '../shared/repo'
import { moveTime } from '../shared/timeMachine'
import * as v from '../shared/validate'
import { resetUser } from '../seed/seed'
import { runDueJobs } from '../worker/run'
import type { Routes } from './router'

// REST handlers: profile, people, occasions (+ reminder jobs), budget insight, orders (read, cancel, approve + pay),
// cards, inbox, conversations, group funds (B3.x), public card / fund pages, demo tools (B4.3).

const OCCASION_TYPES: OccasionType[] = [
  'birthday',
  'anniversary',
  'women_day',
  'teacher_day',
  'tet',
  'wedding',
  'farewell',
  'thank_you',
  'other',
]
const CARD_STYLES: CardStyle[] = ['wishes', 'luc_bat', 'verse_4', 'verse_5', 'cau_doi', 'funny', 'formal', 'romantic']
const CARD_MODES: CardMode[] = ['own', 'polish', 'ai']
const CARD_LANGUAGES: CardLanguage[] = ['vi', 'en', 'both']
const CARD_REFINES: CardRefine[] = ['shorter', 'funnier', 'add_name', 'fix_spelling']

// Fields a client may set on a recipient (memories have their own routes; id is server-owned)
function recipientFields(b: Record<string, unknown>, partial: boolean): Partial<Recipient> {
  const fields: Partial<Recipient> = {
    name: partial ? v.optStr(b.name, 'name', 60) : v.str(b.name, 'name', 60),
    relationship: partial ? v.optStr(b.relationship, 'relationship', 40) : v.str(b.relationship, 'relationship', 40),
    kinshipTerm: v.optStr(b.kinshipTerm, 'kinshipTerm', 20),
    birthday: v.optIsoDate(b.birthday, 'birthday'),
    address: v.optStr(b.address, 'address', 200),
    deliveryArea: v.optStr(b.deliveryArea, 'deliveryArea', 40),
    interests: b.interests === undefined ? (partial ? undefined : []) : v.strArray(b.interests, 'interests', 20, 60),
    notes: v.optStr(b.notes, 'notes', 500),
    email: optEmail(b.email),
  }
  // Editing: an emptied optional field clears it (the edit form sends '')
  if (partial)
    for (const k of ['birthday', 'address', 'deliveryArea', 'notes', 'email'] as const) if (b[k] === '') fields[k] = ''
  return fields
}

// No kinship term given: how the sender usually calls them, from a title in the name or the relationship (SPEC §5.10)
const withKinship = (p: NewPerson): NewPerson => ({ ...p, kinshipTerm: p.kinshipTerm || kinshipFor(p.name, p.relationship) })

// Where the gift email goes; '' clears it on PATCH
function optEmail(raw: unknown): string | undefined {
  const s = v.optStr(raw, 'email', 120)?.trim().toLowerCase()
  if (s === undefined) return undefined
  if (s && !isEmail(s)) throw new HttpError(400, 'invalid_email', 'email is not a valid address')
  return s
}

// Demo top-up limits (SPEC §9.4.8)
export const TOPUP_MIN = 10_000
export const TOPUP_MAX = 2_000_000
export const MAX_BALANCE = 20_000_000

// Opens a self-signed-up user's account on their first call (sign-up saves the name before anything else runs)
async function ensureAccount(userId: string, name?: string) {
  if (!(await repo.findStoredProfile(userId))) await resetUser(userId, new Date(), name)
}

const withPinSet = async (user: AuthUser, p: UserProfile): Promise<UserProfile> => ({
  ...p,
  pinSet: await hasPin(user.userId),
  isAdmin: isAdmin(user) || undefined,
  partner: await partnerOf(user.userId),
})

async function recipientOr404(userId: string, id: string) {
  const r = await repo.getRecipient(userId, id)
  if (!r) throw notFound()
  return r
}

// Orders as of now: booked parcels that are due move to out_for_delivery / delivered on read (B2.6)
async function currentOrders(userId: string, orders: Order[]) {
  const { timeOffsetDays } = await repo.getStoredProfile(userId)
  return advanceOrders(userId, orders, timeOffsetDays)
}

async function withCard(userId: string, order: Order) {
  const card = order.cardId ? await repo.getCard(userId, order.cardId) : undefined
  return { ...order, card: card && repo.toApiCard(card) }
}

export const routes: Routes = {
  // ---------- profile, wallet ----------
  // A self-signed-up user's first call opens their account: demo wallet, vouchers, welcome note (seed/personas.ts)
  'GET /me': async ({ user }) => {
    await ensureAccount(user.userId)
    return withPinSet(user, await repo.getProfile(user.userId))
  },

  'PATCH /me': async ({ user, body }) => {
    const b = v.obj(body)
    const name = v.optStr(b.name, 'name', 40)?.trim()
    await ensureAccount(user.userId, name)
    const address = b.address === '' ? '' : v.optStr(b.address, 'address', 200)?.trim()
    const changes = {
      ...(name ? { name } : {}),
      ...(address !== undefined ? { address } : {}),
      language: v.optOneOf(b.language, 'language', ['vi', 'en'] as const),
      txnCap: v.optInt(b.txnCap, 'txnCap', 0, 50_000_000),
      monthlyCap: v.optInt(b.monthlyCap, 'monthlyCap', 0, 200_000_000),
      monthlyGiftBudget: v.optInt(b.monthlyGiftBudget, 'monthlyGiftBudget', 0, 200_000_000),
      onboarded: v.optBool(b.onboarded, 'onboarded'),
    }
    // Raising a spending limit needs the PIN; lowering one doesn't (PLAN.md §4.2)
    const current = await repo.getStoredProfile(user.userId)
    const raising =
      (changes.txnCap !== undefined && changes.txnCap > current.txnCap) ||
      (changes.monthlyCap !== undefined && changes.monthlyCap > current.monthlyCap)
    if (raising) await checkPin(user.userId, b.pin)
    return withPinSet(user, await repo.updateProfile(user.userId, changes))
  },

  // Create the payment PIN (onboarding), or change it with the current one (Settings)
  'POST /me/pin': async ({ user, body }) => {
    const b = v.obj(body)
    await ensureAccount(user.userId)
    await setPin(user.userId, b.pin, b.currentPin)
    return withPinSet(user, await repo.getProfile(user.userId))
  },

  'GET /ledger': ({ user }) => repo.listLedger(user.userId),

  // Demo top-up: pick an amount, confirm with the PIN, and the demo wallet is credited with a `topup` ledger entry.
  // Capped so the demo stays believable: 10.000₫–2.000.000₫ a time, in steps of 10.000₫, and a 20.000.000₫ balance.
  'POST /wallet/topup': async ({ user, body }) => {
    const b = v.obj(body)
    const amount = v.int(b.amount, 'amount', TOPUP_MIN, TOPUP_MAX)
    if (amount % 10_000) throw new HttpError(400, 'bad_amount', 'Top up in steps of 10.000₫')
    await ensureAccount(user.userId)
    await checkPin(user.userId, b.pin)
    const profile = await repo.getStoredProfile(user.userId)
    if (profile.walletBalance + amount > MAX_BALANCE)
      throw new HttpError(409, 'balance_cap', `The demo wallet holds at most ${MAX_BALANCE.toLocaleString('vi-VN')}₫`)
    try {
      await payments.credit({ userId: user.userId, amount, kind: 'topup', note: 'Nạp tiền vào ví demo', expectBalance: profile.walletBalance })
    } catch (err) {
      if (err instanceof ConditionFailed) throw new HttpError(409, 'changed', 'Your balance just changed: try again')
      throw err
    }
    return withPinSet(user, await repo.getProfile(user.userId))
  },
  // Every voucher the user has or can see (own, shop, Giftie), usable ones first
  'GET /vouchers': ({ user }) => walletVouchers(user.userId),
  'POST /vouchers/redeem': ({ user, body }) => redeemCode(user.userId, v.str(v.obj(body).code, 'code', 20)),

  // ---------- people ----------
  'GET /recipients': async ({ user }) =>
    (await repo.listRecipients(user.userId)).sort((a, b) => a.name.localeCompare(b.name, 'vi')),

  // A new person; with a birthday, its yearly occasion and reminder too (shared/people.ts, same as save_recipient)
  'POST /recipients': async ({ user, body }) => {
    const b = v.obj(body)
    const { recipient } = await addPerson(
      user.userId,
      withKinship(recipientFields(b, false) as NewPerson),
      v.strArray(b.memories, 'memories', 20, 300),
    )
    return recipient
  },

  'GET /recipients/:id': async ({ user, params }) => {
    const [r, occasions, orders] = await Promise.all([
      recipientOr404(user.userId, params.id),
      repo.listOccasions(user.userId),
      repo.listOrders(user.userId).then((all) => currentOrders(user.userId, all)),
    ])
    return {
      ...r,
      occasions: occasions.filter((o) => o.recipientId === r.id),
      orders: orders.filter((o) => o.recipientId === r.id),
    }
  },

  // Person detail "Sửa": any field; the birthday occasion and its reminder follow (shared/people.ts)
  'PATCH /recipients/:id': async ({ user, params, body }) => {
    const before = await recipientOr404(user.userId, params.id)
    const changes = recipientFields(v.obj(body), true)
    if (changes.name !== undefined && !changes.name.trim()) throw new HttpError(400, 'invalid_name', 'name is empty')
    let after: Recipient
    try {
      after = await repo.updateRecipient(user.userId, params.id, changes)
    } catch (err) {
      if (err instanceof ConditionFailed) throw notFound()
      throw err
    }
    await syncBirthday(user.userId, before, after)
    return after
  },

  'DELETE /recipients/:id': ({ user, params }) => deletePerson(user.userId, params.id),

  // Privacy screen (K4.9): forget one memory
  'DELETE /recipients/:id/memories/:memoryId': async ({ user, params }) => {
    const r = await recipientOr404(user.userId, params.id)
    const memories = r.memories.filter((m) => m.id !== params.memoryId)
    if (memories.length === r.memories.length) throw notFound()
    return repo.updateRecipient(user.userId, r.id, { memories })
  },

  // ---------- occasions ----------
  'GET /occasions': async ({ user, query }) => {
    const all = await repo.listOccasions(user.userId)
    // ?from=&to= filters one-off occasions by date; recurring ones always come back (the client projects them)
    return all
      .filter((o) => o.recurring || ((!query.from || o.date >= query.from) && (!query.to || o.date <= query.to)))
      .sort((a, b) => a.date.slice(5).localeCompare(b.date.slice(5)))
  },

  'POST /occasions': async ({ user, body }) => {
    const b = v.obj(body)
    const recipientId = v.optStr(b.recipientId, 'recipientId', 40)
    if (recipientId) await recipientOr404(user.userId, recipientId)
    const occasion: Occasion = {
      id: newId('o'),
      recipientId,
      type: v.oneOf(b.type, 'type', OCCASION_TYPES),
      title: v.str(b.title, 'title', 80),
      date: v.isoDate(b.date, 'date'),
      recurring: v.optBool(b.recurring, 'recurring') ?? false,
      reminderDaysBefore: v.optInt(b.reminderDaysBefore, 'reminderDaysBefore', 0, 60) ?? 7,
    }
    return createOccasion(user.userId, occasion)
  },

  'DELETE /occasions/:id': async ({ user, params }) => {
    try {
      await deleteItem(repo.occasionKey(user.userId, params.id), { mustExist: true })
    } catch (err) {
      if (err instanceof ConditionFailed) throw notFound()
      throw err
    }
    await deleteItem(jobKey(user.userId, reminderJobId(params.id))) // its reminder, if one was armed
  },

  'GET /insights/budget': async ({ user }) => {
    const [profile, occasions, recipients, orders] = await Promise.all([
      repo.getProfile(user.userId),
      repo.listOccasions(user.userId),
      repo.listRecipients(user.userId),
      repo.listOrders(user.userId),
    ])
    return budgetInsight(profile, occasions, recipients, orders)
  },

  // ---------- orders & cards ----------
  'GET /orders': async ({ user }) => currentOrders(user.userId, await repo.listOrders(user.userId)),

  'GET /orders/:id': async ({ user, params }) => {
    const order = await repo.getOrder(user.userId, params.id)
    if (!order) throw notFound()
    const [current] = await currentOrders(user.userId, [order])
    return withCard(user.userId, current)
  },

  // ConfirmSheet "Pay": PIN, caps, balance and a re-derived price, then one transaction for the money and the order
  'POST /orders/:id/approve': async ({ user, params, body }) => {
    const pin = v.str(v.obj(body).pin, 'pin', 12)
    return withCard(user.userId, await approveOrder(user.userId, params.id, pin, loadCatalog))
  },

  // Only a pending order can be cancelled; the condition makes a race with Approve impossible
  'POST /orders/:id/cancel': async ({ user, params }) => {
    const order = await repo.getOrder(user.userId, params.id)
    if (!order) throw notFound()
    try {
      return await updateItem<Order>(
        repo.orderKey(user.userId, order.id),
        {
          status: 'cancelled',
          statusHistory: [...order.statusHistory, { status: 'cancelled', at: new Date().toISOString() }],
        },
        { condition: '#s = :pending', names: { '#s': 'status' }, values: { ':pending': 'pending_approval' } },
      )
    } catch (err) {
      if (err instanceof ConditionFailed) throw new HttpError(409, 'not_pending', 'Order is no longer pending')
      throw err
    }
  },

  // Card studio "Generate 3 options" and refine chips (DESIGN.md §4.4): the same writer as the agent's compose_card
  'POST /cards/compose': async ({ user, body }) => {
    const b = v.obj(body)
    const req: ComposeCardRequest = {
      recipientId: v.optStr(b.recipientId, 'recipientId', 60),
      occasionType: v.optOneOf(b.occasionType, 'occasionType', OCCASION_TYPES),
      mode: v.oneOf(b.mode, 'mode', CARD_MODES),
      style: v.oneOf(b.style, 'style', CARD_STYLES),
      length: v.oneOf(b.length, 'length', ['short', 'medium'] as const),
      language: v.oneOf(b.language, 'language', CARD_LANGUAGES),
      draft: v.optStr(b.draft, 'draft', 1000),
      memories: b.memories === undefined ? undefined : v.strArray(b.memories, 'memories', 3, 300),
      refine: v.optOneOf(b.refine, 'refine', CARD_REFINES),
    }
    if ((req.refine || req.mode === 'polish') && !req.draft)
      throw new HttpError(400, 'bad_request', 'draft is required to refine or polish')
    const [profile, recipient] = await Promise.all([
      repo.getStoredProfile(user.userId),
      req.recipientId ? repo.getRecipient(user.userId, req.recipientId) : undefined,
    ])
    try {
      // Generated text is checked before it's shown (B2.8); the user's own draft (mode own) is theirs to write
      const write = () =>
        composeCard(
          req,
          { senderName: profile.name, recipient, occasionType: req.occasionType, toneSamples: profile.toneSamples },
          generateText,
        )
      const { options } = req.mode === 'own' ? { options: await write() } : await writeCheckedCard(write)
      return { options }
    } catch (err) {
      if (err instanceof CardRejected)
        throw new HttpError(422, 'card_rejected', 'The writer could not produce a suitable message, try another style')
      const name = (err as Error).name
      if (name === 'ThrottlingException' || /every draft failed/.test((err as Error).message))
        throw new HttpError(503, 'writer_busy', 'The card writer is busy, please try again')
      throw err
    }
  },

  // A card can be edited until its gift is delivered (or the order is refunded or cancelled): after that the recipient
  // may already have opened it (SPEC §9.2 D11)
  'PATCH /cards/:id': async ({ user, params, body }) => {
    const b = v.obj(body)
    const order = (await repo.listOrders(user.userId)).find((o) => o.cardId === params.id)
    if (order && ['delivered', 'refunded', 'cancelled'].includes(order.status))
      throw new HttpError(409, 'card_locked', 'This card can no longer be changed: the gift was delivered or the order closed')
    try {
      const card = await updateItem<repo.StoredCard>(repo.cardKey(user.userId, params.id), {
        message: b.message === undefined ? undefined : v.str(b.message, 'message', 1000),
        templateId: v.optStr(b.templateId, 'templateId', 60),
        style: v.optOneOf(b.style, 'style', CARD_STYLES),
        mode: v.optOneOf(b.mode, 'mode', CARD_MODES),
        language: v.optOneOf(b.language, 'language', CARD_LANGUAGES),
      })
      return repo.toApiCard(card)
    } catch (err) {
      if (err instanceof ConditionFailed) throw notFound()
      throw err
    }
  },

  // Public card page /c/:slug (no login): only the card and display names, never the owner's other data
  'GET /public/cards/:slug': async ({ params }) => {
    const hit = await repo.findBySlug<repo.StoredCard>(params.slug, 'CARD')
    if (!hit) throw notFound()
    const card = hit.item
    const [profile, order] = await Promise.all([
      repo.getStoredProfile(hit.owner),
      card.orderId ? repo.getOrder(hit.owner, card.orderId) : undefined,
    ])
    const recipientId = card.recipientId ?? order?.recipientId
    const recipient = recipientId ? await repo.getRecipient(hit.owner, recipientId) : undefined
    const res: PublicCard = {
      card: repo.toApiCard(card),
      fromName: card.fromNames.join(', ') || profile.name,
      recipientName: recipient?.name ?? '',
      transferAmount: order?.type === 'transfer' ? order.transferAmount : undefined,
      occasionType: card.occasionType as OccasionType | undefined,
    }
    return res
  },

  // ---------- inbox, conversations ----------
  'GET /notifications': ({ user }) => repo.listNotifications(user.userId),

  'POST /notifications/:id/read': async ({ user, params }) => {
    try {
      await updateItem(repo.notificationKey(user.userId, params.id), { read: true })
    } catch (err) {
      if (err instanceof ConditionFailed) throw notFound()
      throw err
    }
  },

  'GET /conversations': async ({ user }) =>
    (await repo.listConversations(user.userId)).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),

  'GET /conversations/:id': async ({ user, params }) => {
    const [conversation, traces] = await Promise.all([
      repo.getConversation(user.userId, params.id),
      repo.listTraces(user.userId, params.id),
    ])
    if (!conversation) throw notFound()
    return { ...conversation, traces }
  },

  // ---------- group funds (B3.2–B3.6): organizer-only, the fund lives in their partition ----------
  'GET /funds': async ({ user }) =>
    (await repo.listFunds(user.userId)).sort((a, b) => a.deadline.localeCompare(b.deadline)),

  'GET /funds/:id': ({ user, params }) => funds.fundDetail(user.userId, params.id),

  'POST /funds/:id/approve': async ({ user, params, body }) => {
    const b = v.obj(body)
    const pin = v.str(b.pin, 'pin', 12)
    const max = v.int(b.approvedMaxPrice, 'approvedMaxPrice', 10_000, 50_000_000)
    return funds.approveFund(user.userId, params.id, pin, max, loadCatalog)
  },

  'POST /funds/:id/remind': ({ user, params }) => funds.remindUnpaid(user.userId, params.id),

  // Demo: the unpaid members pay ~2 s apart while the organizer's screen polls; auto-buy runs at 100%
  'POST /funds/:id/simulate': ({ user, params }) => funds.simulateTeammates(user.userId, params.id, loadCatalog),

  'POST /funds/:id/expire': ({ user, params }) => funds.expireFund(user.userId, params.id, new Date(), true),

  'POST /funds/:id/deadline-action': async ({ user, params, body }) => {
    const b = v.obj(body)
    const action = v.oneOf(b.action, 'action', ['extend', 'downgrade', 'refund'] as const)
    const newDeadline = v.optStr(b.newDeadline, 'newDeadline', 30)
    return funds.deadlineAction(user.userId, params.id, action, newDeadline, await loadCatalog())
  },

  // Public chip-in page /g/:slug (no login): fund title, progress and first names only
  'GET /public/funds/:slug': async ({ params }) => {
    const hit = await repo.findBySlug<GroupFund>(params.slug, 'FUND')
    if (!hit) throw notFound()
    return funds.publicFund(hit.owner, hit.item)
  },

  'POST /public/funds/:slug/contribute': async ({ params, body }) => {
    const b = v.obj(body)
    return funds.contributePublic(
      params.slug,
      {
        name: v.str(b.name, 'name', 40).trim(),
        amount: v.int(b.amount, 'amount', 10_000, 10_000_000),
        wish: v.optStr(b.wish, 'wish', 200)?.trim() || undefined,
      },
      loadCatalog,
    )
  },

  // ---------- B2B dashboard (B4.10) ----------
  // Admin dashboard, view only (shared/admin.ts): every account's users, money, orders, funds and agent use
  'GET /admin/overview': async ({ user }) => {
    if (!isAdmin(user)) throw new HttpError(403, 'forbidden', 'Admins only')
    return adminOverview()
  },

  'GET /team/employees': ({ user }) => repo.listEmployees(user.userId),

  // ---------- demo tools (B4.3) ----------
  'POST /demo/time': async ({ user, body }) => {
    const action = v.oneOf(v.obj(body).action, 'action', ['jump_next_occasion', 'plus_day', 'reset'] as const)
    return moveTime(user.userId, action, (u) => runDueJobs(new Date(), u))
  },

  'POST /demo/reset': async ({ user }) => {
    const { onboarded, name } = await repo.getStoredProfile(user.userId)
    await resetUser(user.userId, new Date(), name)
    const fresh = onboarded ? await repo.updateProfile(user.userId, { onboarded: true }) : await repo.getProfile(user.userId)
    return withPinSet(user, fresh)
  },

  // Shop partner portal, admin shop management, failed-delivery choices (docs/PARTNERS.md)
  ...partnerRoutes,
  // The Shop tab: browse partner shops and buy without the assistant
  ...shopRoutes,
}

