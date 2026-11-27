import demo from '../shared/demo-accounts.json'
import type {
  Contribution,
  DeadlineAction,
  FundDetail,
  GroupFeedItem,
  GroupFund,
  OrderItem,
  PublicFund,
} from '../shared/contracts'

// Group funds while VITE_MOCK_API=true (PLAN.md §4.5, seed/personas.md Demo 2). Lan's Fund A (boss's birthday, 60%)
// and Fund B (farewell, about to miss its deadline), plus funds the agent mock creates in chat.
// State lives in localStorage and is re-read on every call, so a /g/:slug tab and the organizer's tab of the same
// browser see one live fund. Simulate / auto-buy / refund run on timers here, as the backend worker would.

interface State {
  funds: GroupFund[]
  contributions: Contribution[]
  feed: GroupFeedItem[]
}

const KEY = 'giftie-mock-funds-v1'
const HOUR = 3_600_000
const now = () => new Date().toISOString()
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR).toISOString()
// Today (or `days` from today) at a fixed local time, e.g. the 17:00 deadline
const dayAt = (days: number, hh: number) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  d.setHours(hh, 0, 0, 0)
  return d.toISOString()
}
const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

let seq = 0
const id = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`

function seed(): State {
  const coffee: OrderItem = { productId: 'p-coffee-box', name: 'Hộp quà cà phê specialty', price: 780_000, quantity: 1 }
  const vest: OrderItem = { productId: 'p-hydration-vest', name: 'Áo vest nước chạy bộ', price: 1_000_000, quantity: 1 }
  const candles: OrderItem = { productId: 'p-candles', name: 'Bộ nến thơm', price: 850_000, quantity: 1 }
  const teaKit: OrderItem = { productId: 'p-travel-tea', name: 'Bộ trà du lịch', price: 450_000, quantity: 1 }

  const fundA: GroupFund = {
    id: 'fund-minh',
    organizerName: 'Lan',
    title: 'Sinh nhật anh Minh 🎂',
    recipientId: 'r-minh',
    giftPlan: { summary: 'Hộp cà phê specialty + áo vest nước chạy bộ + thiệp chung', items: [coffee, vest] },
    targetAmount: 2_000_000,
    collected: 1_200_000,
    approvedMaxPrice: 1_900_000,
    approvalAt: hoursFromNow(-72),
    status: 'collecting',
    deadline: dayAt(1, 17),
    publicSlug: 'sinh-nhat-anh-minh',
  }
  const fundB: GroupFund = {
    id: 'fund-thao',
    organizerName: 'Lan',
    title: 'Chia tay chị Thảo 👋',
    recipientId: 'r-thao',
    giftPlan: { summary: 'Bộ nến thơm + bộ trà du lịch + thiệp chung', items: [candles, teaKit] },
    targetAmount: 1_500_000,
    collected: 500_000,
    approvedMaxPrice: 1_400_000,
    approvalAt: hoursFromNow(-48),
    status: 'collecting',
    deadline: dayAt(0, 18),
    publicSlug: 'chia-tay-chi-thao',
  }

  const paidA: [string, number, string?][] = [
    ['Lan', -72, 'Chúc anh luôn giữ lửa như ngày đầu!'],
    ['Quang', -70, 'Sub-3 marathon năm sau nha anh 🏃'],
    ['Mai', -48],
    ['Đức', -46, 'Happy birthday boss!'],
    ['Trang', -24],
    ['Phong', -22],
  ]
  const contributions: Contribution[] = [
    ...paidA.map(([name, h, wish]) => ({
      id: id('c'),
      fundId: fundA.id,
      name,
      amount: 200_000,
      status: 'paid' as const,
      simulated: name !== 'Lan',
      wish,
      paidAt: hoursFromNow(h),
    })),
    ...['Hiếu', 'Ngọc', 'Bình', 'Tâm'].map((name) => ({
      id: id('c'),
      fundId: fundA.id,
      name,
      amount: 200_000,
      status: 'unpaid' as const,
      simulated: true,
      remindedAt: name === 'Hiếu' ? hoursFromNow(-20) : undefined,
    })),
    ...[
      ['Lan', -40],
      ['Mai', -30],
    ].map(([name, h]) => ({
      id: id('c'),
      fundId: fundB.id,
      name: name as string,
      amount: 250_000,
      status: 'paid' as const,
      simulated: name !== 'Lan',
      paidAt: hoursFromNow(h as number),
    })),
    ...['Tuấn', 'Vân', 'Khánh', 'Ly'].map((name) => ({
      id: id('c'),
      fundId: fundB.id,
      name,
      amount: 250_000,
      status: 'unpaid' as const,
      simulated: true,
    })),
  ]
  const feed: GroupFeedItem[] = [
    { id: id('f'), fundId: fundA.id, kind: 'created', text: `Lan đã tạo quỹ và duyệt trước kế hoạch quà (tối đa ${vnd(1_900_000)})`, createdAt: hoursFromNow(-72) },
    ...contributions
      .filter((c) => c.fundId === fundA.id && c.status === 'paid')
      .map((c) => ({ id: id('f'), fundId: fundA.id, kind: 'paid' as const, text: `${c.name} đã góp ${vnd(c.amount)}`, createdAt: c.paidAt! })),
    { id: id('f'), fundId: fundA.id, kind: 'reminded', text: 'Đã nhắc Hiếu', createdAt: hoursFromNow(-20) },
    { id: id('f'), fundId: fundB.id, kind: 'created', text: `Lan đã tạo quỹ và duyệt trước kế hoạch quà (tối đa ${vnd(1_400_000)})`, createdAt: hoursFromNow(-48) },
    ...contributions
      .filter((c) => c.fundId === fundB.id && c.status === 'paid')
      .map((c) => ({ id: id('f'), fundId: fundB.id, kind: 'paid' as const, text: `${c.name} đã góp ${vnd(c.amount)}`, createdAt: c.paidAt! })),
  ]
  return { funds: [fundA, fundB], contributions, feed }
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    // fall through to a fresh seed
  }
  const s = seed()
  save(s)
  return s
}

function save(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // private mode: state still works for this page load
    memory = s
  }
}
let memory: State | undefined

// Read-modify-write against the shared state
function update<T>(fn: (s: State) => T): T {
  const s = memory ?? load()
  const result = fn(s)
  save(s)
  return result
}

const fail = (status: number, code: string) => Object.assign(new Error(code), { status })

function find(s: State, fundId: string) {
  const fund = s.funds.find((f) => f.id === fundId)
  if (!fund) throw fail(404, 'not_found')
  return fund
}

function detail(s: State, fundId: string): FundDetail {
  return {
    fund: find(s, fundId),
    contributions: s.contributions.filter((c) => c.fundId === fundId),
    // Newest first; same-millisecond items (a payment and the 100% it causes) keep their real order
    feed: s.feed
      .map((f, i) => [f, i] as const)
      .filter(([f]) => f.fundId === fundId)
      .sort(([a, i], [b, j]) => b.createdAt.localeCompare(a.createdAt) || j - i)
      .map(([f]) => f),
  }
}

const addFeed = (s: State, fundId: string, kind: GroupFeedItem['kind'], text: string) =>
  s.feed.push({ id: id('f'), fundId, kind, text, createdAt: now() })

const recipientNames: Record<string, string> = { 'r-minh': 'Anh Minh', 'r-thao': 'Chị Thảo', 'r-hai': 'Hải' }

function pay(s: State, fund: GroupFund, name: string, amount: number, wish?: string, simulated = false) {
  const open = s.contributions.find((c) => c.fundId === fund.id && c.status === 'unpaid' && c.name === name)
  if (open) Object.assign(open, { status: 'paid', amount, wish, paidAt: now() })
  else
    s.contributions.push({ id: id('c'), fundId: fund.id, name, amount, status: 'paid', simulated, wish, paidAt: now() })
  fund.collected += amount
  addFeed(s, fund.id, 'paid', `${name} đã góp ${vnd(amount)}`)
  if (fund.collected >= fund.targetAmount && fund.status !== 'reached') {
    fund.status = 'reached'
    addFeed(s, fund.id, 'reached', 'Đã đủ 100%! Giftie đang đặt quà theo kế hoạch đã duyệt…')
    setTimeout(() => autoBuy(fund.id), 2500)
  }
}

// At 100%: order within approvedMaxPrice, then refund the surplus equally to everyone who paid (PLAN.md §4.2)
function autoBuy(fundId: string) {
  update((s) => {
    const fund = find(s, fundId)
    if (fund.status !== 'reached') return
    const total = fund.giftPlan.items.reduce((sum, i) => sum + i.price * i.quantity, 0)
    if (total > fund.approvedMaxPrice) {
      addFeed(s, fund.id, 'reached', `Giá hiện tại ${vnd(total)} cao hơn mức đã duyệt ${vnd(fund.approvedMaxPrice)}: cần ${fund.organizerName} duyệt lại`)
      return
    }
    fund.status = 'ordered'
    addFeed(s, fund.id, 'ordered', `Giftie đã đặt quà ${vnd(total)} (trong mức đã duyệt ${vnd(fund.approvedMaxPrice)})`)
    refundSurplus(s, fund, fund.collected - total)
  })
}

function refundSurplus(s: State, fund: GroupFund, surplus: number) {
  const paid = s.contributions.filter((c) => c.fundId === fund.id && c.status === 'paid')
  if (surplus <= 0 || !paid.length) return
  const each = Math.floor(surplus / paid.length / 1000) * 1000
  if (!each) return
  addFeed(s, fund.id, 'refunded', `Hoàn tiền thừa ${vnd(each)} cho mỗi người (${paid.length} người, tổng ${vnd(each * paid.length)})`)
}

// --- handlers (wired in apiMock.ts) ---

export const listFunds = () => update((s) => s.funds)

export const getFund = (fundId: string) => update((s) => detail(s, fundId))

export function remindUnpaid(fundId: string) {
  return update((s) => {
    const unpaid = s.contributions.filter((c) => c.fundId === fundId && c.status === 'unpaid')
    unpaid.forEach((c) => (c.remindedAt = now()))
    if (unpaid.length) addFeed(s, fundId, 'reminded', `Đã nhắc ${unpaid.map((c) => c.name).join(', ')}`)
    return detail(s, fundId)
  })
}

// Demo: every unpaid member pays, ~2.5 s apart (≈10 s for Fund A's four)
export function simulateTeammates(fundId: string) {
  const unpaid = update((s) => {
    const fund = find(s, fundId)
    if (fund.status !== 'collecting' && fund.status !== 'extended') throw fail(409, 'not_collecting')
    if (!fund.approvalAt) throw fail(409, 'not_approved')
    return s.contributions.filter((c) => c.fundId === fundId && c.status === 'unpaid').map((c) => [c.name, c.amount] as const)
  })
  unpaid.forEach(([name, amount], i) =>
    setTimeout(
      () =>
        update((s) => {
          const fund = find(s, fundId)
          if (fund.status === 'collecting' || fund.status === 'extended') pay(s, fund, name, amount, undefined, true)
        }),
      1200 + i * 2500,
    ),
  )
  return getFund(fundId)
}

// Demo: the deadline passes now
export function expireFund(fundId: string) {
  return update((s) => {
    const fund = find(s, fundId)
    if (fund.status !== 'collecting' && fund.status !== 'extended') throw fail(409, 'not_collecting')
    fund.status = 'deadline_missed'
    fund.deadline = now()
    addFeed(s, fund.id, 'deadline_missed', `Đã hết hạn khi mới góp được ${vnd(fund.collected)} / ${vnd(fund.targetAmount)}. ${fund.organizerName} chọn cách xử lý nhé.`)
    return detail(s, fundId)
  })
}

export function deadlineAction(fundId: string, action: DeadlineAction, newDeadline?: string) {
  return update((s) => {
    const fund = find(s, fundId)
    if (fund.status !== 'deadline_missed') throw fail(409, 'not_missed')
    fund.deadlineAction = action
    if (action === 'extend') {
      fund.status = 'extended'
      fund.deadline = newDeadline ?? dayAt(2, 17)
      addFeed(s, fund.id, 'extended', `Đã gia hạn đến ${new Date(fund.deadline).toLocaleDateString('vi-VN')}`)
    } else if (action === 'downgrade') {
      // The cheapest plan item that fits in what was collected
      const pick = [...fund.giftPlan.items].sort((a, b) => a.price - b.price).find((i) => i.price <= fund.collected)
      if (!pick) throw fail(409, 'nothing_affordable')
      fund.status = 'downgraded'
      addFeed(s, fund.id, 'downgraded', `Đã đặt phương án rẻ hơn: ${pick.name} ${vnd(pick.price)}`)
      refundSurplus(s, fund, fund.collected - pick.price)
    } else {
      fund.status = 'refunded'
      const paid = s.contributions.filter((c) => c.fundId === fund.id && c.status === 'paid')
      paid.forEach((c) => (c.status = 'refunded'))
      addFeed(s, fund.id, 'refunded', `Đã hoàn ${vnd(fund.collected)} cho ${paid.length} người`)
    }
    return detail(s, fundId)
  })
}

export function approveFund(fundId: string, pin: string, approvedMaxPrice: number) {
  if (pin !== demo.pin) throw fail(403, 'wrong_pin')
  return update((s) => {
    const fund = find(s, fundId)
    fund.approvalAt = now()
    fund.approvedMaxPrice = approvedMaxPrice
    addFeed(s, fund.id, 'created', `${fund.organizerName} đã duyệt trước kế hoạch quà (tối đa ${vnd(approvedMaxPrice)})`)
    return fund
  })
}

function toPublic(s: State, fund: GroupFund): PublicFund {
  const contributions = s.contributions.filter((c) => c.fundId === fund.id)
  return {
    fund: {
      title: fund.title,
      organizerName: fund.organizerName,
      targetAmount: fund.targetAmount,
      collected: fund.collected,
      status: fund.status,
      deadline: fund.deadline,
      publicSlug: fund.publicSlug,
    },
    recipientName: recipientNames[fund.recipientId ?? ''] ?? '',
    contributions: contributions.map(({ name, amount, status }) => ({ name, amount, status })),
    suggestedAmount: contributions[0]?.amount ?? 200_000,
  }
}

const bySlug = (s: State, slug: string) => {
  const fund = s.funds.find((f) => f.publicSlug === slug)
  if (!fund) throw fail(404, 'not_found')
  return fund
}

export const getPublicFund = (slug: string) => update((s) => toPublic(s, bySlug(s, slug)))

export function contribute(slug: string, name: string, amount: number, wish?: string) {
  return update((s) => {
    const fund = bySlug(s, slug)
    if (fund.status !== 'collecting' && fund.status !== 'extended') throw fail(409, 'not_collecting')
    if (!name.trim() || amount < 10_000) throw fail(400, 'invalid')
    pay(s, fund, name.trim(), amount, wish?.trim() || undefined)
    return toPublic(s, fund)
  })
}

// Agent mock's create_group_fund: a new fund waiting for the organizer's PIN pre-approval
export function createFundMock(input: {
  title: string
  recipientId: string
  recipientName: string
  perPerson: number
  members: string[]
  plan: OrderItem[]
  planSummary: string
}): GroupFund {
  return update((s) => {
    recipientNames[input.recipientId] = input.recipientName
    const fund: GroupFund = {
      id: id('fund'),
      organizerName: 'Bạn',
      title: input.title,
      recipientId: input.recipientId,
      giftPlan: { summary: input.planSummary, items: input.plan },
      targetAmount: input.perPerson * input.members.length,
      collected: 0,
      approvedMaxPrice: 0,
      approvalAt: '', // empty until the organizer pre-approves with a PIN
      status: 'collecting',
      deadline: dayAt(3, 17),
      publicSlug: id('quy'),
    }
    s.funds.unshift(fund)
    input.members.forEach((name) =>
      s.contributions.push({ id: id('c'), fundId: fund.id, name, amount: input.perPerson, status: 'unpaid', simulated: true }),
    )
    addFeed(s, fund.id, 'created', `Đã tạo quỹ: ${input.members.length} người × ${vnd(input.perPerson)}`)
    return fund
  })
}

// Settings → Reset demo data will call this later (B4.3); handy in dev too
export const resetFundsMock = () => save(seed())
