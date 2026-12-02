import { addDays, daysBetween, nextOccurrence, toIsoDate } from '../lib/dates'
import demo from '../shared/demo-accounts.json'
import type {
  AgentTrace,
  ApiResponse,
  ApiRoute,
  Card,
  ChatMessage,
  ComposeCardRequest,
  Conversation,
  DeadlineAction,
  DeliverySlot,
  LedgerEntry,
  Notification,
  Occasion,
  Order,
  OrderItem,
  Recipient,
  UiBlock,
  UserProfile,
  Voucher,
} from '../shared/contracts'
import { planGiftLink } from '../lib/links'
import { isValidEmail } from '../lib/text'
import { composeCardMock } from './cardWriterMock'
import * as funds from './fundsMock'

// Answers REST routes with Khôi's persona (seed/personas.md) while the backend routes don't exist yet.
// Enabled with VITE_MOCK_API=true (see .env.example). Dates are relative to today, like the real seed.
// Routes without a mock reject, so missing pieces show up as visible errors rather than fake data.

const T = toIsoDate(new Date())
const at = (days: number) => `${addDays(T, days)}T09:00:00.000+07:00`
// A birthday whose next occurrence is `days` from today, with a fixed birth year
const birthday = (year: number, days: number) => `${year}${addDays(T, days).slice(4)}`

const ONBOARDED_KEY = 'giftie-mock-onboarded'

const me: UserProfile = {
  id: 'u-khoi',
  name: 'Khôi',
  persona: 'solo',
  language: 'vi',
  walletBalance: 5_000_000,
  txnCap: 2_000_000,
  monthlyCap: 5_000_000,
  monthSpent: 0,
  monthlyGiftBudget: 1_500_000,
  timeOffsetDays: 0,
  today: T,
  toneSamples: ['Chúc mẹ luôn khoẻ, cười nhiều hơn con nha.'],
  onboarded: (() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === '1'
    } catch {
      return true // no storage: don't show the intro on every reload
    }
  })(),
}

const recipients: Recipient[] = [
  {
    id: 'r-me',
    name: 'Mẹ',
    relationship: 'mother',
    kinshipTerm: 'mẹ',
    birthday: birthday(1968, 3),
    address: '12 Lê Văn Sỹ, Phú Nhuận, TP.HCM',
    deliveryArea: 'HCM',
    interests: ['trà sen', 'trồng lan', 'cải lương', 'nấu ăn'],
    memories: [
      { id: 'm1', text: 'Mẹ thích trà sen Tây Hồ, không thích đồ ngọt', source: 'user', createdAt: at(-200) },
      { id: 'm2', text: 'Năm ngoái tặng mẹ khăn lụa, mẹ dùng suốt', source: 'agent', createdAt: at(-362) },
      { id: 'm3', text: 'Mẹ hay đau lưng, đang tập dưỡng sinh', source: 'agent', createdAt: at(-90) },
      { id: 'm4', text: 'Mẹ đang trồng 3 chậu lan hồ điệp ở ban công', source: 'user', createdAt: at(-60) },
    ],
  },
  {
    id: 'r-vy',
    name: 'Vy',
    relationship: 'partner',
    kinshipTerm: 'em',
    birthday: birthday(1999, 24),
    address: '88 Nguyễn Trãi, Quận 1, TP.HCM',
    deliveryArea: 'HCM',
    interests: ['matcha', 'gấu bông', 'phim Hàn', 'chụp ảnh film'],
    memories: [
      { id: 'm5', text: 'Vy dị ứng phấn hoa, đừng tặng hoa tươi', source: 'user', createdAt: at(-150) },
      { id: 'm6', text: 'Vy đang học chụp film, thích máy ảnh cũ', source: 'agent', createdAt: at(-30) },
    ],
  },
  {
    id: 'r-tung',
    name: 'Tùng',
    relationship: 'friend',
    kinshipTerm: 'bạn',
    birthday: birthday(1998, 12),
    address: 'Hải Châu, Đà Nẵng',
    deliveryArea: 'DN',
    interests: ['board game', 'bia thủ công', 'cầu lông'],
    memories: [{ id: 'm7', text: 'Tùng ở Đà Nẵng, giao hàng nhanh khó; nên chọn e-voucher', source: 'agent', createdAt: at(-100) }],
  },
  {
    id: 'r-ha',
    name: 'Chị Hà',
    relationship: 'mentor',
    kinshipTerm: 'chị',
    birthday: birthday(1990, 45),
    address: '25 Võ Văn Tần, Quận 3, TP.HCM',
    deliveryArea: 'HCM',
    interests: ['sách', 'yoga', 'cây cảnh nhỏ'],
    memories: [{ id: 'm8', text: 'Chị Hà chuyển sang làm freelance, hay làm việc ở quán cà phê', source: 'agent', createdAt: at(-20) }],
  },
  {
    id: 'r-ba',
    name: 'Ba',
    relationship: 'father',
    kinshipTerm: 'ba',
    birthday: birthday(1965, 71),
    address: '12 Lê Văn Sỹ, Phú Nhuận, TP.HCM',
    deliveryArea: 'HCM',
    interests: ['cà phê phin', 'cờ tướng', 'bóng đá'],
    memories: [{ id: 'm9', text: 'Ba bỏ thuốc được 1 năm rồi, đừng tặng gì liên quan rượu thuốc', source: 'user', createdAt: at(-120) }],
  },
]

const occasions: Occasion[] = [
  ...recipients.map((r): Occasion => ({
    id: `o-bday-${r.id}`,
    recipientId: r.id,
    type: 'birthday',
    title: `Sinh nhật ${r.name}`,
    date: r.birthday!,
    recurring: true,
    reminderDaysBefore: r.id === 'r-tung' ? 3 : 7,
  })),
  { id: 'o-anniv-vy', recipientId: 'r-vy', type: 'anniversary', title: 'Kỷ niệm 2 năm với Vy', date: addDays(T, 40), recurring: false, reminderDaysBefore: 5 },
]

const atTime = (days: number, time: string) => `${addDays(T, days)}T${time}:00.000+07:00`

// A delivered past order: paid and scheduled when placed, out for delivery and delivered the next morning
const order = (
  o: Omit<Order, 'voucherIds' | 'subtotal' | 'discount' | 'shipping' | 'statusHistory' | 'status' | 'createdAt'>,
  days: number,
  discount = 0,
): Order => ({
  ...o,
  voucherIds: discount ? ['v-freeship20'] : [],
  subtotal: o.total + discount,
  discount,
  shipping: 0,
  status: 'delivered',
  statusHistory: [
    { status: 'paid', at: at(days) },
    { status: 'scheduled', at: at(days) },
    { status: 'out_for_delivery', at: atTime(days + 1, '08:10') },
    { status: 'delivered', at: atTime(days + 1, '10:25') },
  ],
  createdAt: at(days),
})

const orders: Order[] = [
  order({ id: 'ord-1', type: 'gift', recipientId: 'r-me', items: [{ productId: 'p-scarf', name: 'Khăn lụa tơ tằm', price: 650_000, quantity: 1 }], total: 650_000 }, -362),
  order({ id: 'ord-2', type: 'gift', recipientId: 'r-vy', items: [{ productId: 'p-matcha', name: 'Set matcha Uji', price: 440_000, quantity: 1 }], total: 420_000 }, -38, 20_000),
  order({ id: 'ord-3', type: 'gift', recipientId: 'r-tung', items: [{ productId: 'p-boardgame', name: 'E-voucher board game café', price: 300_000, quantity: 1 }], total: 300_000 }, -75),
]

// Khôi's ledger (seed/personas.md): 3 gift payments and a top-up, from a 6.250.000₫ start to 5.000.000₫
const STARTING_BALANCE = 6_250_000
const ledger: LedgerEntry[] = (() => {
  const rows: Omit<LedgerEntry, 'balanceAfter'>[] = [
    { id: 'l-1', kind: 'gift_payment', amount: -650_000, orderId: 'ord-1', note: 'Khăn lụa tơ tằm → Mẹ', createdAt: at(-362) },
    { id: 'l-3', kind: 'gift_payment', amount: -300_000, orderId: 'ord-3', note: 'E-voucher board game café → Tùng', createdAt: at(-75) },
    { id: 'l-2', kind: 'gift_payment', amount: -420_000, orderId: 'ord-2', note: 'Set matcha Uji → Vy', createdAt: at(-38) },
    { id: 'l-4', kind: 'topup', amount: 120_000, note: 'Nạp tiền vào ví demo', createdAt: at(-10) },
  ]
  let balance = STARTING_BALANCE
  return rows.map((r) => ({ ...r, balanceAfter: (balance += r.amount) })).reverse() // newest first
})()

const vouchers: Voucher[] = [
  { id: 'v-tra15', code: 'TRA15', title: 'Giảm 15% trà & cà phê', type: 'percent', value: 15, maxDiscount: 100_000, minSpend: 300_000, scope: { category: 'tea_coffee' }, stackable: true, expiresAt: at(30) },
  { id: 'v-freeship20', code: 'FREESHIP20', title: 'Miễn phí giao hàng', type: 'free_ship', value: 20_000, minSpend: 0, scope: {}, stackable: true, expiresAt: at(60) },
  { id: 'v-bday50', code: 'BDAY50', title: 'Giảm 50.000₫ quà sinh nhật', type: 'fixed', value: 50_000, minSpend: 400_000, scope: {}, stackable: false, expiresAt: at(20) },
  { id: 'v-cake10', code: 'CAKE10', title: 'Giảm 10% bánh kem', type: 'percent', value: 10, minSpend: 0, scope: { category: 'cakes' }, stackable: true, expiresAt: at(2) },
]

// Khôi's inbox (seed/personas.md: the 7-days-before reminder for Mẹ already fired and is unread)
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const notifications: Notification[] = [
  {
    id: 'n-mom',
    type: 'reminder',
    title: 'Sinh nhật Mẹ còn 3 ngày 🎂',
    body: 'Mẹ thích trà sen, không ăn đồ ngọt. Giftie lên kế hoạch quà giúp bạn nhé?',
    link: planGiftLink({ id: 'r-me', name: 'Mẹ' }, { id: 'o-bday-r-me', title: 'Sinh nhật Mẹ' }, 'Giúp mình lên kế hoạch quà sinh nhật Mẹ, tầm 500k'),
    read: false,
    createdAt: hoursAgo(3),
  },
  {
    id: 'n-fund',
    type: 'group',
    title: 'Quỹ "Sinh nhật anh Minh" đã góp 60%',
    body: '6/10 người đã góp. Còn 4 người, hạn chót chiều mai.',
    link: '/groups/fund-minh',
    read: true,
    createdAt: hoursAgo(20),
  },
  {
    id: 'n-matcha',
    type: 'delivery',
    title: 'Đã giao quà cho Vy',
    body: 'Set matcha Uji đã đến tay Vy lúc 10:25.',
    link: '/orders/ord-2',
    read: true,
    createdAt: atTime(-37, '10:25'),
  },
  {
    id: 'n-welcome',
    type: 'system',
    title: 'Chào mừng bạn đến với Giftie 🎁',
    body: 'Giftie nhớ giúp bạn mọi dịp, lên kế hoạch quà và chỉ hỏi bạn một lần trước khi trả tiền.',
    link: '/people',
    read: true,
    createdAt: at(-400),
  },
]

// Cards created by the agent mock's card flow (the real ones come from request_approval, B2.4). Kept in
// localStorage so a card link copied from the chat also opens in a new tab (/c/:slug) of the same browser.
const CARDS_KEY = 'giftie-mock-cards'
const CONVS_KEY = 'giftie-mock-conversations'
const cards = new Map<string, Card>(loadCards())
const conversations = new Map<string, Conversation>(loadConversations())
let lastCardId: string | undefined

function loadConversations(): [string, Conversation][] {
  try {
    return JSON.parse(localStorage.getItem(CONVS_KEY) ?? '[]')
  } catch {
    return []
  }
}

export function rememberTurnMock(id: string, userText: string, assistantText: string, blocks: UiBlock[]) {
  const now = new Date().toISOString()
  const prev = conversations.get(id)
  const messages: ChatMessage[] = [
    ...(prev?.messages ?? []),
    { role: 'user', text: userText, createdAt: now },
    {
      role: 'assistant',
      text: assistantText || undefined,
      blocks: blocks.length ? blocks : undefined,
      createdAt: now,
    },
  ]
  conversations.set(id, { id, title: prev?.title ?? userText.slice(0, 60), messages, updatedAt: now })
  try {
    localStorage.setItem(CONVS_KEY, JSON.stringify([...conversations].slice(-20)))
  } catch {
    // ignore storage errors
  }
}

function loadCards(): [string, Card][] {
  try {
    return JSON.parse(localStorage.getItem(CARDS_KEY) ?? '[]')
  } catch {
    return []
  }
}

function saveCards() {
  try {
    localStorage.setItem(CARDS_KEY, JSON.stringify([...cards].slice(-20)))
  } catch {
    // private mode or storage full: links just won't survive a reload
  }
}

export function rememberCardMock(card: Card) {
  cards.set(card.id, card)
  lastCardId = card.id
  saveCards()
}

// /c/demo always works, for the user guide and the video
const demoCard: Card = {
  id: 'card-demo',
  templateId: 'birthday-corners',
  message:
    'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương\nLòng mẹ như nắng quê hương\nNgày ngày hạnh phúc, con đường thênh thang',
  style: 'luc_bat',
  mode: 'ai',
  language: 'vi',
  fromNames: ['Khôi'],
  publicSlug: 'demo',
}

// What the agent mock's request_approval step creates: a pending order with the chosen slot and the latest card
export function createPendingOrderMock(slot: DeliverySlot, item: OrderItem, discount: number): Order {
  const shipping = 20_000 + slot.fee
  const order: Order = {
    id: `ord-${Date.now()}`,
    type: 'gift',
    recipientId: 'r-me',
    items: [item],
    voucherIds: discount ? ['v-tra15', 'v-freeship20'] : [],
    subtotal: item.price,
    discount,
    shipping,
    total: item.price - discount + shipping,
    status: 'pending_approval',
    statusHistory: [{ status: 'pending_approval', at: new Date().toISOString() }],
    deliverySlot: slot,
    cardId: lastCardId,
    createdAt: new Date().toISOString(),
  }
  orders.unshift(order)
  return order
}

const fail = (status: number, code: string) => Object.assign(new Error(code), { status })

const withCard = (o: Order) => ({ ...o, card: o.cardId ? cards.get(o.cardId) : undefined })

type Handler = (params: Record<string, string>, body: unknown) => unknown

const handlers: Partial<Record<ApiRoute, Handler>> = {
  // Admin only in local dev, so the /admin page can be checked without Cognito
  'GET /me': () => ({ ...me, isAdmin: import.meta.env.DEV || undefined }),
  'PATCH /me': (_, body) => {
    const { pin, ...changes } = body as Partial<UserProfile> & { pin?: string }
    const raising =
      (changes.txnCap !== undefined && changes.txnCap > me.txnCap) ||
      (changes.monthlyCap !== undefined && changes.monthlyCap > me.monthlyCap)
    if (raising && pin !== demo.pin) throw fail(403, 'wrong_pin')
    Object.assign(me, changes)
    if (changes.onboarded !== undefined)
      try {
        localStorage.setItem(ONBOARDED_KEY, changes.onboarded ? '1' : '0')
      } catch {
        // fine: shown again next reload
      }
    return me
  },
  // Mock mode is the demo account: changing its PIN only checks the current one
  'POST /me/pin': (_, body) => {
    const { pin, currentPin } = body as { pin: string; currentPin?: string }
    if (!/^d{6}$/.test(pin)) throw fail(400, 'invalid_pin')
    if (currentPin !== demo.pin) throw fail(403, 'wrong_pin')
    return me
  },
  // Admin dashboard: a small sample (the real one reads every account, backend/shared/admin.ts)
  'GET /admin/overview': () => ({
    generatedAt: new Date().toISOString(),
    truncated: false,
    users: {
      total: 2,
      demo: 1,
      selfSignedUp: 1,
      new7d: 1,
      active7d: 1,
      rows: [
        { userId: 'khoi', name: me.name, demo: true, wallet: me.walletBalance, monthSpent: me.monthSpent, orders: orders.length, funds: 0, lastActive: new Date().toISOString() },
        { userId: 'ngoc@gmail.com', name: 'Ngọc', demo: false, wallet: 5_000_000, monthSpent: 0, orders: 0, funds: 0, openedAt: new Date().toISOString() },
      ],
    },
    money: { walletTotal: me.walletBalance + 5_000_000, paidToday: 0, paid7d: 650_000, refunds7d: 0 },
    orders: {
      total: orders.length,
      byStatus: orders.reduce<Record<string, number>>((acc, o) => ((acc[o.status] = (acc[o.status] ?? 0) + 1), acc), {}),
      byType: { gift: orders.length },
      recent: orders.slice(0, 20).map((o) => ({ ...o, userId: 'khoi' })),
    },
    funds: { total: 2, byStatus: { collecting: 1, ordered: 1 }, collected: 1_800_000, open: 1, dueIn3Days: 1 },
    agent: {
      conversations7d: 3,
      chatUsers7d: 1,
      toolSteps: 14,
      guardrailSteps: 4,
      avgToolMs: 420,
      topTools: [
        { tool: 'search_catalog', count: 4 },
        { tool: 'present_options', count: 4 },
        { tool: 'compose_card', count: 2 },
      ],
    },
    moneyCheck: { accounts: 2, problems: [] },
  }),
  // Time machine (PLAN.md §4.4): shifts the user's "today"; jumping fires the reminder that would be due
  'POST /demo/time': (_, body) => {
    const { action } = body as { action: 'jump_next_occasion' | 'plus_day' | 'reset' }
    if (action === 'reset') me.timeOffsetDays = 0
    else if (action === 'plus_day') me.timeOffsetDays += 1
    else {
      const next = occasions
        .map((o) => ({ o, date: nextOccurrence(o.date, me.today, o.recurring) }))
        .map((x) => ({ ...x, left: daysBetween(me.today, x.date) }))
        .filter((x) => x.left > 7)
        .sort((a, b) => a.left - b.left)[0]
      if (next) {
        me.timeOffsetDays += next.left - 7
        const person = recipients.find((r) => r.id === next.o.recipientId)
        notifications.push({
          id: `n-jump-${Date.now()}`,
          type: 'reminder',
          title: `${next.o.title} còn 7 ngày`,
          body: person ? `Giftie nhớ ${person.interests.slice(0, 2).join(', ')}. Lên kế hoạch quà nhé?` : 'Lên kế hoạch quà nhé?',
          link: person
            ? planGiftLink(person, { id: next.o.id, title: next.o.title }, `Giúp mình lên kế hoạch quà ${next.o.title.toLowerCase()}`)
            : '/calendar',
          read: false,
          createdAt: new Date().toISOString(),
        })
      }
    }
    me.today = addDays(T, me.timeOffsetDays)
    return me
  },
  'POST /demo/reset': () => {
    funds.resetFundsMock()
    conversations.clear()
    try {
      localStorage.removeItem('giftie-mock-cards')
      localStorage.removeItem(CONVS_KEY)
      localStorage.removeItem(ONBOARDED_KEY)
    } catch {
      // nothing stored
    }
    return me // the page reloads, which resets the rest of this in-memory mock
  },
  'GET /recipients': () => recipients,
  'POST /recipients': (_, body) => {
    const b = body as Omit<Recipient, 'id' | 'memories'>
    if (b.email && !isValidEmail(b.email)) throw fail(400, 'invalid_email')
    const r: Recipient = { ...b, id: `r-${Date.now()}`, interests: b.interests ?? [], memories: [] }
    recipients.push(r)
    if (r.birthday)
      occasions.push({
        id: `o-${Date.now()}`,
        recipientId: r.id,
        type: 'birthday',
        title: `Sinh nhật ${r.name}`,
        date: r.birthday,
        recurring: true,
        reminderDaysBefore: 7,
      })
    return r
  },
  'GET /recipients/:id': ({ id }) => {
    const r = recipients.find((x) => x.id === id)
    if (!r) throw Object.assign(new Error('not_found'), { status: 404 })
    return { ...r, occasions: occasions.filter((o) => o.recipientId === id), orders: orders.filter((o) => o.recipientId === id) }
  },
  'PATCH /recipients/:id': ({ id }, body) => {
    const r = recipients.find((x) => x.id === id)
    if (!r) throw fail(404, 'not_found')
    const patch = body as Partial<Recipient>
    if (patch.email && !isValidEmail(patch.email)) throw fail(400, 'invalid_email')
    Object.assign(r, patch)
    const bday = occasions.find((o) => o.recipientId === id && o.type === 'birthday')
    if (bday && r.birthday) bday.date = r.birthday
    return r
  },
  // Same rule as the backend (shared/people.ts): not while a gift for them is still in progress
  'DELETE /recipients/:id': ({ id }) => {
    const i = recipients.findIndex((x) => x.id === id)
    if (i < 0) throw fail(404, 'not_found')
    const live = ['pending_approval', 'paid', 'scheduled', 'out_for_delivery']
    if (orders.some((o) => o.recipientId === id && live.includes(o.status))) throw fail(409, 'person_busy')
    for (const o of orders) if (o.recipientId === id) o.recipientName ??= recipients[i].name
    for (let j = occasions.length - 1; j >= 0; j--) if (occasions[j].recipientId === id) occasions.splice(j, 1)
    recipients.splice(i, 1)
  },
  'DELETE /recipients/:id/memories/:memoryId': ({ id, memoryId }) => {
    const r = recipients.find((x) => x.id === id)
    if (!r) throw fail(404, 'not_found')
    r.memories = r.memories.filter((m) => m.id !== memoryId)
    return r
  },
  'GET /occasions': () => occasions,
  // Typical spend per relationship (the real tool learns it from past orders)
  'GET /insights/budget': () => {
    const typical: Record<string, number> = { mother: 500_000, father: 500_000, partner: 600_000, mentor: 400_000, friend: 300_000 }
    const upcomingOccasions = occasions
      .map((o) => ({ o, date: nextOccurrence(o.date, me.today, o.recurring) }))
      .filter(({ date }) => daysBetween(me.today, date) >= 0 && daysBetween(me.today, date) <= 30)
      .map(({ o, date }) => ({
        occasionId: o.id,
        title: o.title,
        date,
        estimate: typical[recipients.find((r) => r.id === o.recipientId)?.relationship ?? ''] ?? 400_000,
      }))
    const heaviest = [...upcomingOccasions].sort((a, b) => b.estimate - a.estimate)[0]
    return {
      windowDays: 30,
      budget: me.monthlyGiftBudget,
      spent: me.monthSpent,
      projected: upcomingOccasions.reduce((sum, o) => sum + o.estimate, 0),
      occasions: upcomingOccasions,
      heaviest,
    }
  },
  'POST /occasions': (_, body) => {
    const o = { ...(body as Omit<Occasion, 'id'>), id: `o-${Date.now()}` }
    occasions.push(o)
    return o
  },
  'DELETE /occasions/:id': ({ id }) => {
    const i = occasions.findIndex((x) => x.id === id)
    if (i < 0) throw fail(404, 'not_found')
    occasions.splice(i, 1)
    return undefined
  },
  'GET /conversations': () =>
    [...conversations.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
  'GET /conversations/:id': ({ id }) => {
    const c = conversations.get(id)
    if (!c) throw fail(404, 'not_found')
    return { ...c, traces: [] as AgentTrace[] }
  },
  'GET /orders': () => orders,
  'GET /ledger': () => ledger,
  'POST /wallet/topup': (_p, body) => {
    const { amount, pin } = body as { amount: number; pin: string }
    if (pin !== demo.pin) throw fail(403, 'wrong_pin')
    if (me.walletBalance + amount > 20_000_000) throw fail(409, 'balance_cap')
    me.walletBalance += amount
    ledger.unshift({ id: `l-${Date.now()}`, kind: 'topup', amount, balanceAfter: me.walletBalance, note: 'Nạp tiền vào ví demo', createdAt: new Date().toISOString() })
    return { ...me }
  },
  'GET /notifications': () => [...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  'POST /notifications/:id/read': ({ id }) => {
    const n = notifications.find((x) => x.id === id)
    if (n) n.read = true
    return undefined
  },
  'GET /funds': () => funds.listFunds(),
  // B2B dashboard (K4.13): same people and policy as Lan's seed (backend/seed/personas.ts)
  'GET /team/employees': () =>
    (
      [
        ['e-1', 'Nguyễn Quang', 'Kỹ thuật', 1994, 4],
        ['e-2', 'Trần Mai', 'Marketing', 1997, 9],
        ['e-3', 'Lê Đức', 'Kỹ thuật', 1992, 15],
        ['e-4', 'Phạm Trang', 'Nhân sự', 1996, 21],
        ['e-5', 'Võ Phong', 'Kinh doanh', 1990, 27],
        ['e-6', 'Đặng Hiếu', 'Kỹ thuật', 1998, 48],
        ['e-7', 'Bùi Ngọc', 'Tài chính', 1993, 75],
        ['e-8', 'Hồ Bình', 'Kinh doanh', 1991, 120],
      ] as const
    ).map(([id, name, department, year, days]) => ({
      id,
      name,
      department,
      birthday: birthday(year, days),
      address: 'Văn phòng Hà Nội, 18 Láng Hạ',
      policyBudget: 400_000,
    })),
  'GET /funds/:id': ({ id }) => funds.getFund(id),
  'POST /funds/:id/remind': ({ id }) => funds.remindUnpaid(id),
  'POST /funds/:id/simulate': ({ id }) => funds.simulateTeammates(id),
  'POST /funds/:id/expire': ({ id }) => funds.expireFund(id),
  'POST /funds/:id/deadline-action': ({ id }, body) => {
    const b = body as { action: DeadlineAction; newDeadline?: string }
    return funds.deadlineAction(id, b.action, b.newDeadline)
  },
  'POST /funds/:id/approve': ({ id }, body) => {
    const b = body as { pin: string; approvedMaxPrice: number }
    return funds.approveFund(id, b.pin, b.approvedMaxPrice)
  },
  'GET /public/funds/:slug': ({ slug }) => funds.getPublicFund(slug),
  'POST /public/funds/:slug/contribute': ({ slug }, body) => {
    const b = body as { name: string; amount: number; wish?: string }
    return funds.contribute(slug, b.name, b.amount, b.wish)
  },
  'GET /vouchers': () =>
    vouchers.map((v) => ({ ...v, source: 'mine' as const, state: v.expiresAt < new Date().toISOString() ? ('expired' as const) : ('usable' as const), timesUsed: 0 })),
  'POST /vouchers/redeem': (_p, body) => {
    const code = String((body as { code?: string }).code ?? '').toUpperCase()
    if (vouchers.some((v) => v.code === code)) throw fail(409, 'already_have')
    throw fail(404, 'unknown_code')
  },
  'GET /orders/:id': ({ id }) => {
    const o = orders.find((x) => x.id === id)
    if (!o) throw fail(404, 'not_found')
    return withCard(o)
  },
  'POST /orders/:id/cancel': ({ id }) => {
    const o = orders.find((x) => x.id === id)
    if (!o) throw fail(404, 'not_found')
    if (o.status !== 'pending_approval') throw fail(409, 'not_pending')
    o.status = 'cancelled'
    o.statusHistory.push({ status: 'cancelled', at: new Date().toISOString() })
    return o
  },
  // Same checks, in the same order, as the real payment (B2.5): PIN, state, caps, balance
  'POST /orders/:id/approve': ({ id }, body) => {
    const o = orders.find((x) => x.id === id)
    if (!o) throw fail(404, 'not_found')
    if ((body as { pin: string }).pin !== demo.pin) throw fail(403, 'wrong_pin')
    if (o.status !== 'pending_approval') throw fail(409, 'not_pending')
    if (o.total > me.txnCap) throw fail(409, 'over_txn_cap')
    if (me.monthSpent + o.total > me.monthlyCap) throw fail(409, 'over_monthly_cap')
    if (o.total > me.walletBalance) throw fail(409, 'insufficient_funds')
    me.walletBalance -= o.total
    me.monthSpent += o.total
    const now = new Date().toISOString()
    const who = recipients.find((r) => r.id === o.recipientId)?.name
    ledger.unshift({
      id: `l-${o.id}`,
      kind: 'gift_payment',
      amount: -o.total,
      balanceAfter: me.walletBalance,
      orderId: o.id,
      note: `${o.items.map((i) => i.name).join(', ')}${who ? ` → ${who}` : ''}`,
      createdAt: now,
    })
    // Like backend/shared/orders.ts afterPayment: a parcel is booked, an e-gift code is sent right away
    o.status = o.deliverySlot ? 'scheduled' : 'delivered'
    o.statusHistory.push({ status: 'paid', at: now })
    o.statusHistory.push(
      o.deliverySlot ? { status: 'scheduled', at: now } : { status: 'delivered', at: now, note: 'E-gift code sent' },
    )
    if (o.deliverySlot)
      notifications.push({
        id: `n-${o.id}`,
        type: 'delivery',
        title: `Đã hẹn giao quà${who ? ` cho ${who}` : ''}`,
        body: `${o.items.map((i) => i.name).join(', ')} · ${o.deliverySlot.date.slice(8)}/${o.deliverySlot.date.slice(5, 7)}, ${o.deliverySlot.from}–${o.deliverySlot.to}`,
        link: `/orders/${o.id}`,
        read: false,
        createdAt: now,
      })
    return withCard(o)
  },
  'POST /cards/compose': (_, body) => {
    const req = body as ComposeCardRequest
    return { options: composeCardMock(req, recipients.find((r) => r.id === req.recipientId)) }
  },
  'PATCH /cards/:id': ({ id }, body) => {
    const card: Card = {
      id,
      templateId: 'birthday-corners',
      message: '',
      style: 'wishes',
      mode: 'ai',
      language: 'vi',
      fromNames: [me.name],
      publicSlug: id,
      ...cards.get(id),
      ...(body as Partial<Card>),
    }
    cards.set(id, card)
    saveCards()
    return card
  },
  'GET /public/cards/:slug': ({ slug }) => {
    const card = slug === 'demo' ? demoCard : [...cards.values()].find((c) => c.publicSlug === slug)
    if (!card) throw fail(404, 'not_found')
    return { card, fromName: card.fromNames.join(', '), recipientName: 'Mẹ', occasionType: 'birthday' }
  },
}

// The writer takes a moment in real life too; keeps the studio's loading state visible
const slow: Partial<Record<ApiRoute, number>> = {
  'POST /cards/compose': 900,
  'POST /orders/:id/approve': 700,
  'POST /public/funds/:slug/contribute': 700,
  'POST /funds/:id/approve': 700,
}

export async function mockApi<R extends ApiRoute>(
  route: R,
  params: Record<string, string> = {},
  body?: unknown,
): Promise<ApiResponse<R>> {
  await new Promise((r) => setTimeout(r, slow[route] ?? 250))
  const handler = handlers[route]
  if (!handler) throw Object.assign(new Error(`no mock for ${route}`), { status: 501 })
  return structuredClone(handler(params, body)) as ApiResponse<R>
}
