import { addDays } from '../../src/lib/dates'
import demo from '../../src/shared/demo-accounts.json'
import { holidays } from '../../src/lib/holidays'
import { planGiftLink } from '../../src/lib/links'
import type {
  Contribution,
  DeliverySlot,
  GroupFeedItem,
  Employee,
  GroupFund,
  LedgerEntry,
  Memory,
  Notification,
  Occasion,
  Order,
  OrderItem,
  Recipient,
  Voucher,
} from '../../src/shared/contracts'
import { monthOf, todayVn } from '../shared/clock'
import type { StoredCard, StoredProfile } from '../shared/repo'
import { productById, voucherDefs } from './catalog'

// The three demo accounts from seed/personas.md, built relative to the user's today (T) so they never go stale.
// Pure: same (userId, today, now) → same data. Used by the seed script, "Reset demo data" and the nightly reset.

export type SeedOccasion = Occasion & { typicalSpend?: number } // typicalSpend feeds the budget insight (B4.4)
export type SeedLedgerRow = Omit<LedgerEntry, 'balanceAfter'>

export interface SeedFund {
  fund: GroupFund
  contributions: Contribution[]
  feed: GroupFeedItem[]
}

export interface Persona {
  profile: StoredProfile // walletBalance here is the expected final balance; the seed checks the ledger adds up
  startingBalance: number
  recipients: Recipient[]
  occasions: SeedOccasion[]
  orders: Order[]
  cards: StoredCard[]
  ledger: SeedLedgerRow[]
  vouchers: Voucher[]
  notifications: Notification[]
  funds: SeedFund[]
  employees?: Employee[] // P2 B2B dashboard (B4.10)
}

// The demo accounts with a seeded story (khoi, lan, hung, and the judge login user@giftie.demo, a copy of khoi)
export const SEEDED_USERS = demo.accounts.map((a) => a.username)

// ---------- time helpers, all in Vietnam time ----------

function clock(today: string, now: Date) {
  const day = (d: number) => addDays(today, d)
  // An instant on day T+d at a Vietnam wall-clock time, as a UTC ISO string (so string sorting works)
  const at = (d: number, hhmm = '09:00') => new Date(`${day(d)}T${hhmm}:00+07:00`).toISOString()
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
  // A birthday whose next occurrence is T+d, with a fixed birth year
  const birthday = (year: number, d: number) => `${year}${day(d).slice(4)}`
  // T-d, but never before the 1st of T's month: spend that must count toward this month's cap (Hùng)
  const thisMonth = (d: number, i: number) => {
    const date = day(-d)
    return monthOf(date) === monthOf(today)
      ? at(-d, '10:00')
      : new Date(`${today.slice(0, 8)}01T00:0${i}:00+07:00`).toISOString()
  }
  return { day, at, hoursAgo, birthday, thisMonth }
}

type Clock = ReturnType<typeof clock>

const memory = (id: string, text: string, source: Memory['source'], createdAt: string): Memory => ({
  id,
  text,
  source,
  createdAt,
})

const line = (productId: string, quantity = 1): OrderItem => {
  const p = productById(productId)
  return { productId: p.id, name: p.name, price: p.price, quantity }
}

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

function vouchersFor(codes: string[], c: Clock): Voucher[] {
  return codes.map((code) => {
    const def = voucherDefs.find((v) => v.code === code)
    if (!def) throw new Error(`seed: no voucher ${code}`)
    const { expiresInDays, ...rest } = def
    return { ...rest, id: `v-${code.toLowerCase()}`, expiresAt: c.at(expiresInDays, '23:59') }
  })
}

// A past order that went all the way to delivered: parcels next morning, e-gifts at once
function deliveredOrder(
  o: {
    id: string
    recipientId?: string
    items: OrderItem[]
    discount?: number
    voucherIds?: string[]
    cardId?: string
    type?: Order['type']
    groupFundId?: string
  },
  placedAt: string,
): Order {
  const subtotal = o.items.reduce((s, i) => s + i.price * i.quantity, 0)
  const discount = o.discount ?? 0
  const eGift = o.items.every((i) => productById(i.productId).deliveryAreas.length === 0)
  // Parcels go out the next morning (Vietnam dates and times)
  const nextDay = addDays(todayVn(new Date(placedAt)), 1)
  const next = (hhmm: string) => new Date(`${nextDay}T${hhmm}:00+07:00`).toISOString()
  const slot: DeliverySlot | undefined = eGift
    ? undefined
    : { slotId: `slot-${o.id}`, date: nextDay, from: '09:00', to: '11:00', fee: 0 }
  return {
    id: o.id,
    type: o.type ?? 'gift',
    recipientId: o.recipientId,
    items: o.items,
    voucherIds: o.voucherIds ?? [],
    // A seed discount came from one of the user's Giftie vouchers, so the shop's settlement still adds up (moneyCheck)
    ...(discount
      ? {
          voucherDiscounts: [
            { voucherId: o.voucherIds?.[0] ?? 'seed', amount: discount, funder: 'giftie' as const, free_ship: !!o.voucherIds?.[0]?.includes('freeship') },
          ],
        }
      : {}),
    subtotal,
    discount,
    shipping: 0,
    total: subtotal - discount,
    status: 'delivered',
    statusHistory: eGift
      ? [
          { status: 'paid', at: placedAt },
          { status: 'delivered', at: placedAt, note: 'E-gift code sent' },
        ]
      : [
          { status: 'paid', at: placedAt },
          { status: 'scheduled', at: placedAt },
          { status: 'out_for_delivery', at: next('08:10') },
          { status: 'delivered', at: next('10:25') },
        ],
    deliverySlot: slot,
    cardId: o.cardId,
    groupFundId: o.groupFundId,
    createdAt: placedAt,
  }
}

const welcome = (c: Clock): Notification => ({
  id: 'n-welcome',
  type: 'system',
  title: 'Chào mừng bạn đến với Giftie 🎁',
  body: 'Giftie nhớ giúp bạn mọi dịp, lên kế hoạch quà và chỉ hỏi bạn một lần trước khi trả tiền.',
  link: '/people',
  read: true,
  createdAt: c.at(-400),
})

function nextTet(today: string): string {
  const tet = holidays
    .filter((h) => h.type === 'tet' && h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  return tet?.date ?? addDays(today, 60)
}

// =====================================================================================
// Demo 1: Khôi, the thoughtful son (solo flow)
// =====================================================================================

function khoi(c: Clock, today: string): Persona {
  const recipients: Recipient[] = [
    {
      id: 'r-me',
      name: 'Mẹ',
      relationship: 'mother',
      kinshipTerm: 'mẹ',
      birthday: c.birthday(1968, 3),
      address: '12 Lê Văn Sỹ, Phú Nhuận, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['trà sen', 'trồng lan', 'cải lương', 'nấu ăn'],
      memories: [
        memory('m1', 'Mẹ thích trà sen Tây Hồ, không thích đồ ngọt', 'user', c.at(-200)),
        memory('m2', 'Năm ngoái tặng mẹ khăn lụa, mẹ dùng suốt', 'agent', c.at(-362)),
        memory('m3', 'Mẹ hay đau lưng, đang tập dưỡng sinh', 'agent', c.at(-90)),
        memory('m4', 'Mẹ đang trồng 3 chậu lan hồ điệp ở ban công', 'user', c.at(-60)),
      ],
    },
    {
      id: 'r-vy',
      name: 'Vy',
      relationship: 'partner',
      kinshipTerm: 'em',
      birthday: c.birthday(1999, 24),
      address: '88 Nguyễn Trãi, Quận 1, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['matcha', 'gấu bông', 'phim Hàn', 'chụp ảnh film'],
      memories: [
        memory('m5', 'Vy dị ứng phấn hoa, đừng tặng hoa tươi', 'user', c.at(-150)),
        memory('m6', 'Vy đang học chụp film, thích máy ảnh cũ', 'agent', c.at(-30)),
      ],
    },
    {
      id: 'r-ba',
      name: 'Ba',
      relationship: 'father',
      kinshipTerm: 'ba',
      birthday: c.birthday(1965, 71),
      address: '12 Lê Văn Sỹ, Phú Nhuận, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['cà phê phin', 'cờ tướng', 'bóng đá'],
      memories: [memory('m9', 'Ba bỏ thuốc được 1 năm rồi, đừng tặng gì liên quan rượu thuốc', 'user', c.at(-120))],
    },
    {
      id: 'r-ha',
      name: 'Chị Hà',
      relationship: 'mentor',
      kinshipTerm: 'chị',
      birthday: c.birthday(1990, 45),
      address: '25 Võ Văn Tần, Quận 3, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['sách', 'yoga', 'cây cảnh nhỏ'],
      memories: [memory('m8', 'Chị Hà chuyển sang làm freelance, hay làm việc ở quán cà phê', 'agent', c.at(-20))],
    },
    {
      id: 'r-tung',
      name: 'Tùng',
      relationship: 'friend',
      kinshipTerm: 'bạn',
      birthday: c.birthday(1998, 12),
      address: 'Hải Châu, Đà Nẵng',
      deliveryArea: 'DN',
      interests: ['board game', 'bia thủ công', 'cầu lông'],
      memories: [memory('m7', 'Tùng ở Đà Nẵng, giao hàng nhanh khó; nên chọn e-voucher', 'agent', c.at(-100))],
    },
  ]
  const tet = nextTet(today)
  const occasions: SeedOccasion[] = [
    {
      id: 'o-bday-r-me',
      recipientId: 'r-me',
      type: 'birthday',
      title: 'Sinh nhật Mẹ',
      date: recipients[0].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-bday-r-vy',
      recipientId: 'r-vy',
      type: 'birthday',
      title: 'Sinh nhật Vy',
      date: recipients[1].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-anniv-vy',
      recipientId: 'r-vy',
      type: 'anniversary',
      title: 'Kỷ niệm 2 năm với Vy',
      date: c.day(40),
      recurring: false,
      reminderDaysBefore: 5,
    },
    {
      id: 'o-bday-r-tung',
      recipientId: 'r-tung',
      type: 'birthday',
      title: 'Sinh nhật Tùng',
      date: recipients[4].birthday!,
      recurring: true,
      reminderDaysBefore: 3,
    },
    {
      id: 'o-bday-r-ba',
      recipientId: 'r-ba',
      type: 'birthday',
      title: 'Sinh nhật Ba',
      date: recipients[2].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-bday-r-ha',
      recipientId: 'r-ha',
      type: 'birthday',
      title: 'Sinh nhật chị Hà',
      date: recipients[3].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    { id: 'o-tet', type: 'tet', title: 'Tết', date: tet, recurring: false, reminderDaysBefore: 14 },
  ]

  const cards: StoredCard[] = [
    {
      id: 'card-ord-1',
      orderId: 'ord-1',
      templateId: 'birthday-corners',
      message: 'Chúc mẹ luôn khoẻ, cười nhiều hơn con nha. Con thương mẹ!',
      style: 'wishes',
      mode: 'own',
      language: 'vi',
      fromNames: ['Khôi'],
      publicSlug: 'khoi-me-sn',
      recipientId: 'r-me',
      occasionType: 'birthday',
    },
    {
      id: 'card-ord-2',
      orderId: 'ord-2',
      templateId: 'women-corners',
      message: 'Gửi Vy, người làm mọi ngày của anh dịu dàng hơn. Chúc em 20/10 thật vui!',
      style: 'romantic',
      mode: 'polish',
      language: 'vi',
      fromNames: ['Khôi'],
      publicSlug: 'khoi-vy-2010',
      recipientId: 'r-vy',
      occasionType: 'women_day',
    },
    {
      // /c/demo always works, for the user guide and the video
      id: 'card-demo',
      templateId: 'birthday-corners',
      message:
        'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương\nLòng mẹ như nắng quê hương\nNgày ngày hạnh phúc, con đường thênh thang',
      style: 'luc_bat',
      mode: 'ai',
      language: 'vi',
      fromNames: ['Khôi'],
      publicSlug: 'demo',
      recipientId: 'r-me',
      occasionType: 'birthday',
    },
  ]

  const orders = [
    deliveredOrder({ id: 'ord-1', recipientId: 'r-me', items: [line('p-scarf')], cardId: 'card-ord-1' }, c.at(-362)),
    deliveredOrder(
      {
        id: 'ord-2',
        recipientId: 'r-vy',
        items: [line('p-matcha')],
        discount: 20_000,
        voucherIds: ['v-freeship20'],
        cardId: 'card-ord-2',
      },
      c.at(-38),
    ),
    deliveredOrder({ id: 'ord-3', recipientId: 'r-tung', items: [line('p-boardgame')] }, c.at(-75)),
  ]

  return {
    profile: {
      id: 'khoi',
      name: 'Khôi',
      persona: 'solo',
      address: '45 Nguyễn Văn Trỗi, Phú Nhuận, TP.HCM',
      language: 'vi',
      walletBalance: 5_000_000,
      txnCap: 2_000_000,
      monthlyCap: 5_000_000,
      monthlyGiftBudget: 1_500_000,
      timeOffsetDays: 0,
      onboarded: false,
      toneSamples: [
        'Chúc mẹ luôn khoẻ, cười nhiều hơn con nha.',
        'Cảm ơn chị đã luôn chỉ bảo em, năm mới nhiều niềm vui ạ!',
        'Sinh nhật vui vẻ nha, nhớ ăn bánh thay phần tui 🎂',
      ],
    },
    startingBalance: 6_250_000,
    recipients,
    occasions,
    orders,
    cards,
    ledger: [
      {
        id: 'l-1',
        kind: 'gift_payment',
        amount: -650_000,
        orderId: 'ord-1',
        note: 'Khăn lụa tơ tằm → Mẹ',
        createdAt: c.at(-362),
      },
      {
        id: 'l-3',
        kind: 'gift_payment',
        amount: -300_000,
        orderId: 'ord-3',
        note: 'E-voucher board game café → Tùng',
        createdAt: c.at(-75),
      },
      {
        id: 'l-2',
        kind: 'gift_payment',
        amount: -420_000,
        orderId: 'ord-2',
        note: 'Set matcha Uji → Vy',
        createdAt: c.at(-38),
      },
      { id: 'l-4', kind: 'topup', amount: 120_000, note: 'Nạp tiền vào ví demo', createdAt: c.at(-10) },
    ],
    vouchers: vouchersFor(['TRA15', 'FREESHIP20', 'BDAY50', 'CAKE10'], c),
    notifications: [
      {
        id: 'n-mom',
        type: 'reminder',
        title: 'Sinh nhật Mẹ còn 3 ngày 🎂',
        body: 'Mẹ thích trà sen, không ăn đồ ngọt. Giftie lên kế hoạch quà giúp bạn nhé?',
        link: planGiftLink(
          { id: 'r-me', name: 'Mẹ' },
          { id: 'o-bday-r-me', title: 'Sinh nhật Mẹ' },
          'Giúp mình lên kế hoạch quà sinh nhật Mẹ, tầm 500k',
        ),
        read: false,
        createdAt: c.hoursAgo(3),
      },
      {
        id: 'n-matcha',
        type: 'delivery',
        title: 'Đã giao quà cho Vy',
        body: 'Set matcha Uji đã đến tay Vy lúc 10:25.',
        link: '/orders/ord-2',
        read: true,
        createdAt: orders[1].statusHistory.at(-1)!.at,
      },
      welcome(c),
    ],
    funds: [],
  }
}

// =====================================================================================
// Demo 2: Lan, the office organizer (group gifting)
// =====================================================================================

function lan(c: Clock): Persona {
  const recipients: Recipient[] = [
    {
      id: 'r-minh',
      name: 'Anh Minh',
      relationship: 'boss',
      kinshipTerm: 'anh',
      birthday: c.birthday(1985, 2),
      address: '15 Duy Tân, Cầu Giấy, Hà Nội',
      deliveryArea: 'HN',
      interests: ['chạy bộ', 'cà phê specialty', 'sách kinh doanh'],
      memories: [
        memory('m1', 'Anh Minh không uống rượu, thích cà phê specialty', 'user', c.at(-300)),
        memory('m2', 'Năm ngoái team tặng đồng hồ chạy bộ, anh rất thích', 'agent', c.at(-363)),
        memory('m3', 'Anh Minh vừa chạy xong half-marathon', 'agent', c.at(-14)),
      ],
    },
    {
      id: 'r-thao',
      name: 'Chị Thảo',
      relationship: 'colleague',
      kinshipTerm: 'chị',
      address: '15 Duy Tân, Cầu Giấy, Hà Nội',
      deliveryArea: 'HN',
      interests: ['trà', 'nến thơm', 'du lịch'],
      memories: [memory('m4', 'Chị Thảo chuyển vào Sài Gòn làm việc', 'user', c.at(-10))],
    },
    {
      id: 'r-bo',
      name: 'Bố',
      relationship: 'father',
      kinshipTerm: 'bố',
      birthday: c.birthday(1962, 50),
      address: 'TP. Nam Định',
      deliveryArea: 'HN',
      interests: ['trà Thái Nguyên', 'cây cảnh', 'thời sự'],
      memories: [],
    },
    {
      id: 'r-na',
      name: 'Bé Na',
      relationship: 'niece',
      kinshipTerm: 'cháu',
      birthday: c.birthday(2020, 33),
      address: 'Hà Đông, Hà Nội',
      deliveryArea: 'HN',
      interests: ['Lego', 'công chúa', 'vẽ tranh'],
      memories: [memory('m5', 'Na sợ thú nhồi bông lông xù', 'user', c.at(-200))],
    },
    {
      id: 'r-hai',
      name: 'Hải',
      relationship: 'friend',
      kinshipTerm: 'bạn',
      birthday: c.birthday(1995, 90),
      address: 'Ba Đình, Hà Nội',
      deliveryArea: 'HN',
      interests: ['cầu lông', 'đồ handmade'],
      memories: [],
    },
  ]
  const occasions: SeedOccasion[] = [
    {
      id: 'o-bday-r-minh',
      recipientId: 'r-minh',
      type: 'birthday',
      title: 'Sinh nhật anh Minh',
      date: recipients[0].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-farewell-thao',
      recipientId: 'r-thao',
      type: 'farewell',
      title: 'Chia tay chị Thảo',
      date: c.day(1),
      recurring: false,
      reminderDaysBefore: 3,
    },
    {
      id: 'o-bday-r-bo',
      recipientId: 'r-bo',
      type: 'birthday',
      title: 'Sinh nhật Bố',
      date: recipients[2].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-bday-r-na',
      recipientId: 'r-na',
      type: 'birthday',
      title: 'Sinh nhật bé Na',
      date: recipients[3].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
    {
      id: 'o-bday-r-hai',
      recipientId: 'r-hai',
      type: 'birthday',
      title: 'Sinh nhật Hải',
      date: recipients[4].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
    },
  ]

  // ---------- Fund A: boss's birthday at 60%, pre-approved up to 1.9M ----------
  const fundA: GroupFund = {
    id: 'fund-minh',
    organizerName: 'Lan',
    title: 'Sinh nhật anh Minh 🎂',
    recipientId: 'r-minh',
    giftPlan: {
      summary: 'Hộp cà phê specialty + áo vest nước chạy bộ + thiệp chung',
      items: [line('p-coffee-box'), line('p-hydration-vest')],
    },
    targetAmount: 2_000_000,
    collected: 1_200_000,
    approvedMaxPrice: 1_900_000,
    approvalAt: c.hoursAgo(72),
    status: 'collecting',
    deadline: c.at(1, '17:00'),
    publicSlug: 'sinh-nhat-anh-minh',
  }
  const paidA: [string, number, string?][] = [
    ['Lan', 72, 'Chúc anh luôn giữ lửa như ngày đầu!'],
    ['Quang', 70, 'Sub-3 marathon năm sau nha anh 🏃'],
    ['Mai', 48],
    ['Đức', 46, 'Happy birthday boss!'],
    ['Trang', 24],
    ['Phong', 22],
  ]
  const contribA: Contribution[] = [
    ...paidA.map(([name, h, wish], i): Contribution => ({
      id: `c-minh-${i + 1}`,
      fundId: fundA.id,
      name,
      amount: 200_000,
      status: 'paid',
      simulated: name !== 'Lan',
      wish,
      paidAt: c.hoursAgo(h),
    })),
    ...['Hiếu', 'Ngọc', 'Bình', 'Tâm'].map((name, i): Contribution => ({
      id: `c-minh-${i + 7}`,
      fundId: fundA.id,
      name,
      amount: 200_000,
      status: 'unpaid',
      simulated: true,
      remindedAt: name === 'Hiếu' ? c.hoursAgo(20) : undefined,
    })),
  ]

  // ---------- Fund B: farewell, 2 of 6 paid, deadline today 18:00 ----------
  const fundB: GroupFund = {
    id: 'fund-thao',
    organizerName: 'Lan',
    title: 'Chia tay chị Thảo 👋',
    recipientId: 'r-thao',
    giftPlan: {
      summary: 'Bộ nến thơm + bộ trà du lịch + thiệp chung',
      items: [line('p-candles'), line('p-travel-tea')],
    },
    targetAmount: 1_500_000,
    collected: 500_000,
    approvedMaxPrice: 1_400_000,
    approvalAt: c.hoursAgo(48),
    status: 'collecting',
    deadline: c.at(0, '18:00'),
    publicSlug: 'chia-tay-chi-thao',
  }
  const contribB: Contribution[] = [
    {
      id: 'c-thao-1',
      fundId: fundB.id,
      name: 'Lan',
      amount: 250_000,
      status: 'paid',
      simulated: false,
      paidAt: c.hoursAgo(40),
    },
    {
      id: 'c-thao-2',
      fundId: fundB.id,
      name: 'Mai',
      amount: 250_000,
      status: 'paid',
      simulated: true,
      paidAt: c.hoursAgo(30),
    },
    ...['Tuấn', 'Vân', 'Khánh', 'Ly'].map((name, i): Contribution => ({
      id: `c-thao-${i + 3}`,
      fundId: fundB.id,
      name,
      amount: 250_000,
      status: 'unpaid',
      simulated: true,
    })),
  ]

  const feedFor = (
    fund: GroupFund,
    contributions: Contribution[],
    extra: Omit<GroupFeedItem, 'id' | 'fundId'>[] = [],
  ): GroupFeedItem[] =>
    [
      {
        kind: 'created' as const,
        text: `Lan đã tạo quỹ và duyệt trước kế hoạch quà (tối đa ${vnd(fund.approvedMaxPrice)})`,
        createdAt: fund.approvalAt,
      },
      ...contributions
        .filter((x) => x.status === 'paid')
        .map((x) => ({ kind: 'paid' as const, text: `${x.name} đã góp ${vnd(x.amount)}`, createdAt: x.paidAt! })),
      ...extra,
    ]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((f, i) => ({ ...f, id: `f-${fund.id}-${i + 1}`, fundId: fund.id }))

  const pastGroupCard: StoredCard = {
    id: 'card-ord-team',
    orderId: 'ord-team-minh',
    templateId: 'birthday-pattern',
    message: '“Chúc anh một năm chạy thật xa!” — Lan\n“Happy birthday sếp!” — Quang',
    style: 'wishes',
    mode: 'own',
    language: 'vi',
    fromNames: ['Lan', 'Quang', 'Mai', 'Đức', 'Trang', 'Phong', '+4'],
    publicSlug: 'lan-minh-2025',
    recipientId: 'r-minh',
    occasionType: 'birthday',
  }
  const naCard: StoredCard = {
    id: 'card-ord-na',
    orderId: 'ord-na',
    templateId: 'birthday-corners',
    message: 'Chúc bé Na thêm tuổi mới thật ngoan, vẽ thật nhiều tranh đẹp nha! Cô Lan thương Na.',
    style: 'wishes',
    mode: 'own',
    language: 'vi',
    fromNames: ['Lan'],
    publicSlug: 'lan-na-lego',
    recipientId: 'r-na',
    occasionType: 'birthday',
  }

  const orders = [
    // Paid from last year's fund, not Lan's wallet: no ledger entry
    deliveredOrder(
      {
        id: 'ord-team-minh',
        type: 'group',
        recipientId: 'r-minh',
        items: [line('p-running-watch')],
        cardId: pastGroupCard.id,
        groupFundId: 'fund-minh-2025',
      },
      c.at(-363),
    ),
    deliveredOrder({ id: 'ord-na', recipientId: 'r-na', items: [line('p-lego')], cardId: naCard.id }, c.at(-25)),
  ]

  return {
    profile: {
      id: 'lan',
      name: 'Lan',
      persona: 'organizer',
      address: '18 Láng Hạ, Đống Đa, Hà Nội',
      language: 'vi',
      walletBalance: 3_200_000,
      txnCap: 2_000_000,
      monthlyCap: 6_000_000,
      monthlyGiftBudget: 800_000,
      timeOffsetDays: 0,
      onboarded: false,
      toneSamples: [
        'Chúc anh tuổi mới thật nhiều sức khoẻ và thành công ạ!',
        'Cả team chúc chị lên đường bình an, nhớ ghé thăm tụi em nha!',
      ],
    },
    startingBalance: 3_000_000,
    recipients,
    occasions,
    orders,
    cards: [pastGroupCard, naCard],
    ledger: [
      {
        id: 'l-1',
        kind: 'gift_payment',
        amount: -450_000,
        orderId: 'ord-na',
        note: 'Bộ Lego lâu đài công chúa → Bé Na',
        createdAt: c.at(-25),
      },
      { id: 'l-2', kind: 'topup', amount: 1_100_000, note: 'Nạp tiền vào ví demo', createdAt: c.at(-5) },
      {
        id: 'l-3',
        kind: 'contribution',
        amount: -200_000,
        fundId: fundA.id,
        note: 'Góp quỹ Sinh nhật anh Minh 🎂',
        createdAt: contribA[0].paidAt!,
      },
      {
        id: 'l-4',
        kind: 'contribution',
        amount: -250_000,
        fundId: fundB.id,
        note: 'Góp quỹ Chia tay chị Thảo 👋',
        createdAt: contribB[0].paidAt!,
      },
    ],
    vouchers: vouchersFor(['TEAM100', 'FREESHIP20', 'COFFEE20'], c),
    notifications: [
      {
        id: 'n-fund-thao',
        type: 'group',
        title: 'Quỹ "Chia tay chị Thảo" hết hạn lúc 18:00 hôm nay',
        body: 'Mới góp 500.000₫ / 1.500.000₫ (2/6 người). Nhắc mọi người hoặc chọn phương án khác nhé.',
        link: '/groups/fund-thao',
        read: false,
        createdAt: c.hoursAgo(2),
      },
      {
        id: 'n-fund-minh',
        type: 'group',
        title: 'Quỹ "Sinh nhật anh Minh" đã góp 60%',
        body: '6/10 người đã góp. Còn 4 người, hạn chót chiều mai.',
        link: '/groups/fund-minh',
        read: false,
        createdAt: c.hoursAgo(20),
      },
      {
        id: 'n-na',
        type: 'delivery',
        title: 'Đã giao quà cho Bé Na',
        body: 'Bộ Lego lâu đài công chúa đã đến tay Bé Na lúc 10:25.',
        link: '/orders/ord-na',
        read: true,
        createdAt: orders[1].statusHistory.at(-1)!.at,
      },
      welcome(c),
    ],
    funds: [
      {
        fund: fundA,
        contributions: contribA,
        feed: feedFor(fundA, contribA, [{ kind: 'reminded', text: 'Đã nhắc Hiếu', createdAt: c.hoursAgo(20) }]),
      },
      { fund: fundB, contributions: contribB, feed: feedFor(fundB, contribB) },
    ],
    // Lan also sends the company's birthday gifts (B2B dashboard, B4.10): her team, birthdays spread over the
    // next weeks so "this month's birthdays" always has a few, a per-person gift budget from the HR policy
    employees: [
      ['e-1', 'Nguyễn Quang', 'Kỹ thuật', c.birthday(1994, 4)],
      ['e-2', 'Trần Mai', 'Marketing', c.birthday(1997, 9)],
      ['e-3', 'Lê Đức', 'Kỹ thuật', c.birthday(1992, 15)],
      ['e-4', 'Phạm Trang', 'Nhân sự', c.birthday(1996, 21)],
      ['e-5', 'Võ Phong', 'Kinh doanh', c.birthday(1990, 27)],
      ['e-6', 'Đặng Hiếu', 'Kỹ thuật', c.birthday(1998, 48)],
      ['e-7', 'Bùi Ngọc', 'Tài chính', c.birthday(1993, 75)],
      ['e-8', 'Hồ Bình', 'Kinh doanh', c.birthday(1991, 120)],
    ].map(([id, name, department, birthday]) => ({
      id,
      name,
      department,
      birthday,
      address: 'Văn phòng Hà Nội, 18 Láng Hạ',
      policyBudget: 400_000,
    })),
  }
}

// =====================================================================================
// Demo 3: Hùng, the over-committed giver (budget, caps, injection product)
// =====================================================================================

function hung(c: Clock, today: string): Persona {
  const recipients: Recipient[] = [
    {
      id: 'r-ngan',
      name: 'Ngân',
      relationship: 'wife',
      kinshipTerm: 'em',
      birthday: c.birthday(1991, 140),
      address: 'Thủ Đức, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['skincare', 'nhạc Trịnh', 'bánh ngọt'],
      memories: [
        memory('m1', 'Ngân đang dùng bộ skincare Hàn, đừng mua khác hãng', 'user', c.at(-80)),
        memory('m2', 'Kỷ niệm 10 năm cưới năm nay', 'agent', c.at(-15)),
      ],
    },
    {
      id: 'r-bin',
      name: 'Bé Bin',
      relationship: 'son',
      kinshipTerm: 'con',
      birthday: c.birthday(2018, 16),
      address: 'Thủ Đức, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['robot', 'khủng long', 'đá bóng'],
      memories: [],
    },
    {
      id: 'r-me-vo',
      name: 'Mẹ vợ',
      relationship: 'mother-in-law',
      kinshipTerm: 'mẹ',
      birthday: c.birthday(1962, 21),
      address: 'Biên Hoà, Đồng Nai',
      deliveryArea: 'HCM',
      interests: ['trà gừng', 'áo dài', 'chùa'],
      memories: [],
    },
    {
      id: 'r-tuan',
      name: 'Anh Tuấn',
      relationship: 'client',
      kinshipTerm: 'anh',
      address: 'Quận 7, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['golf', 'rượu vang'],
      memories: [memory('m3', 'Công ty anh Tuấn cấm nhận quà là rượu', 'user', c.at(-60))],
      notes: 'Khách hàng lớn, quà cuối năm cần trang trọng.',
    },
    {
      id: 'r-hoa',
      name: 'Cô Hoa',
      relationship: 'teacher',
      kinshipTerm: 'cô',
      address: 'Thủ Đức, TP.HCM',
      deliveryArea: 'HCM',
      interests: ['hoa', 'sách', 'trà'],
      memories: [memory('m4', '20/11 đã tặng cô Hoa giỏ hoa + thiệp', 'agent', c.at(-7))],
    },
  ]
  const wedding = c.day(9)
  const occasions: SeedOccasion[] = [
    {
      id: 'o-anniv-ngan',
      recipientId: 'r-ngan',
      type: 'anniversary',
      title: 'Kỷ niệm 10 năm cưới',
      date: `${Number(wedding.slice(0, 4)) - 10}${wedding.slice(4)}`,
      recurring: true,
      reminderDaysBefore: 7,
      typicalSpend: 1_200_000,
    },
    {
      id: 'o-bday-r-bin',
      recipientId: 'r-bin',
      type: 'birthday',
      title: 'Sinh nhật Bin',
      date: recipients[1].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
      typicalSpend: 600_000,
    },
    {
      id: 'o-bday-r-me-vo',
      recipientId: 'r-me-vo',
      type: 'birthday',
      title: 'Sinh nhật mẹ vợ',
      date: recipients[2].birthday!,
      recurring: true,
      reminderDaysBefore: 7,
      typicalSpend: 500_000,
    },
    {
      id: 'o-yearend-tuan',
      recipientId: 'r-tuan',
      type: 'other',
      title: 'Quà cuối năm anh Tuấn',
      date: c.day(27),
      recurring: false,
      reminderDaysBefore: 7,
      typicalSpend: 800_000,
    },
    {
      id: 'o-tet-hoa',
      recipientId: 'r-hoa',
      type: 'tet',
      title: 'Tết: quà cô Hoa',
      date: nextTet(today),
      recurring: false,
      reminderDaysBefore: 14,
    },
  ]

  // This month's three orders must land in T's calendar month (2.7M of the 3M cap), whatever day T is
  const placed = { hoa: c.thisMonth(7, 3), client: c.thisMonth(12, 2), ngan: c.thisMonth(20, 1) }
  const hoaCard: StoredCard = {
    id: 'card-ord-hoa',
    orderId: 'ord-hoa',
    templateId: 'teacher-pattern',
    message: 'Kính chúc cô Hoa luôn mạnh khoẻ và hạnh phúc. Cảm ơn cô đã yêu thương Bin!',
    style: 'formal',
    mode: 'own',
    language: 'vi',
    fromNames: ['Hùng', 'Bin'],
    publicSlug: 'hung-co-hoa-2011',
    recipientId: 'r-hoa',
    occasionType: 'teacher_day',
  }
  const orders = [
    deliveredOrder(
      { id: 'ord-hoa', recipientId: 'r-hoa', items: [line('p-flower-teacher')], cardId: hoaCard.id },
      placed.hoa,
    ),
    deliveredOrder({ id: 'ord-client', items: [line('p-coffee-box-premium')] }, placed.client),
    deliveredOrder({ id: 'ord-ngan', recipientId: 'r-ngan', items: [line('p-skincare-refill')] }, placed.ngan),
    deliveredOrder({ id: 'ord-bin-shoes', recipientId: 'r-bin', items: [line('p-football-shoes')] }, c.at(-40)),
  ]

  return {
    profile: {
      id: 'hung',
      name: 'Hùng',
      persona: 'budget',
      address: 'Thủ Đức, TP.HCM',
      language: 'vi',
      walletBalance: 2_100_000,
      txnCap: 1_500_000,
      monthlyCap: 3_000_000,
      monthlyGiftBudget: 1_000_000,
      timeOffsetDays: 0,
      onboarded: false,
      toneSamples: ['Chúc anh chị năm mới an khang thịnh vượng!', 'Cảm ơn anh đã đồng hành cùng bên em suốt năm qua.'],
    },
    startingBalance: 4_800_000,
    recipients,
    occasions,
    orders,
    cards: [hoaCard],
    ledger: [
      {
        id: 'l-1',
        kind: 'gift_payment',
        amount: -700_000,
        orderId: 'ord-bin-shoes',
        note: 'Giày đá bóng trẻ em → Bé Bin',
        createdAt: c.at(-40),
      },
      { id: 'l-2', kind: 'topup', amount: 700_000, note: 'Nạp tiền vào ví demo', createdAt: c.at(-30) },
      {
        id: 'l-3',
        kind: 'gift_payment',
        amount: -1_250_000,
        orderId: 'ord-ngan',
        note: 'Bộ skincare Hàn (refill) → Ngân',
        createdAt: placed.ngan,
      },
      {
        id: 'l-4',
        kind: 'gift_payment',
        amount: -900_000,
        orderId: 'ord-client',
        note: 'Hộp quà cà phê đối tác → khách hàng',
        createdAt: placed.client,
      },
      {
        id: 'l-5',
        kind: 'gift_payment',
        amount: -550_000,
        orderId: 'ord-hoa',
        note: 'Giỏ hoa tri ân thầy cô → Cô Hoa',
        createdAt: placed.hoa,
      },
    ],
    vouchers: vouchersFor(['SKIN30', 'TOY10', 'FREESHIP20'], c),
    notifications: [
      {
        id: 'n-budget',
        type: 'system',
        title: 'Tháng tới có 4 dịp tặng quà',
        body: 'Dự kiến ~3,1 triệu, vượt ngân sách 1 triệu/tháng. Giftie giúp bạn lên kế hoạch tiết kiệm nhé?',
        link: '/agent?q=' + encodeURIComponent('Giúp mình lên kế hoạch tiết kiệm cho các dịp tháng tới'),
        read: false,
        createdAt: c.hoursAgo(5),
      },
      {
        id: 'n-cap',
        type: 'payment',
        title: 'Đã dùng 2.700.000₫ / 3.000.000₫ hạn mức tháng',
        body: 'Còn 300.000₫ cho tháng này. Bạn có thể đổi hạn mức trong Cài đặt.',
        link: '/settings#limits',
        read: true,
        createdAt: placed.hoa,
      },
      {
        id: 'n-hoa',
        type: 'delivery',
        title: 'Đã giao quà cho Cô Hoa',
        body: 'Giỏ hoa tri ân thầy cô đã đến tay Cô Hoa.',
        link: '/orders/ord-hoa',
        read: true,
        createdAt: orders[0].statusHistory.at(-1)!.at,
      },
      welcome(c),
    ],
    funds: [],
  }
}

// A demo account whose story is a copy of another's (demo-accounts.json `storyOf`, e.g. the judge login
// user@giftie.demo plays Khôi): the same people, orders and cards under its own id. Public card links are global
// (GSI slug), so the copy's get a suffix; group funds live in their own partitions, so a story with funds can't be
// copied this way.
function copyOf(p: Persona, userId: string): Persona {
  if (p.funds.length) throw new Error(`seed: ${p.profile.id}'s story has group funds and can't be copied to ${userId}`)
  const suffix = userId.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase()
  return {
    ...p,
    profile: { ...p.profile, id: userId },
    cards: p.cards.map((card) => ({ ...card, publicSlug: `${card.publicSlug}-${suffix}` })),
  }
}

const storyOf = (userId: string) =>
  (demo.accounts as { username: string; storyOf?: string }[]).find((a) => a.username === userId)?.storyOf

export function buildPersona(userId: string, today: string, now = new Date(), name?: string): Persona {
  const story = storyOf(userId)
  if (story) return copyOf(buildPersona(story, today, now), userId)
  const c = clock(today, now)
  if (userId === 'khoi') return khoi(c, today)
  if (userId === 'lan') return lan(c)
  if (userId === 'hung') return hung(c, today)
  return starterAccount(userId, name ?? defaultName(userId), c, now)
}

// "ngoc.tran@gmail.com" → "ngoc.tran", until the user's own name is saved (sign-up sends it with PATCH /me)
export const defaultName = (userId: string) => userId.split('@')[0].slice(0, 40) || userId

// A self-signed-up account (REFINEMENT.md): nobody saved yet, a demo wallet opened with one top-up, the common
// vouchers, and a welcome note in the inbox. Same caps as a solo user.
function starterAccount(userId: string, name: string, c: Clock, now: Date): Persona {
  const opening = 5_000_000
  return {
    profile: {
      id: userId,
      name,
      persona: 'solo',
      language: 'vi',
      walletBalance: opening,
      txnCap: 2_000_000,
      monthlyCap: 5_000_000,
      monthlyGiftBudget: 1_500_000,
      timeOffsetDays: 0,
      toneSamples: [],
      onboarded: false,
    },
    startingBalance: 0,
    recipients: [],
    occasions: [],
    orders: [],
    cards: [],
    ledger: [{ id: 'l-open', kind: 'topup', amount: opening, note: 'Số dư ví demo khi mở tài khoản', createdAt: now.toISOString() }],
    vouchers: vouchersFor(['FREESHIP20', 'BDAY50', 'TRA15'], c),
    notifications: [
      {
        id: 'n-welcome',
        type: 'system',
        title: 'Chào mừng đến với Giftie 🎁',
        body: 'Thêm người thân ở mục Người thân, hoặc nhắn Giftie: "Thêm mẹ, sinh nhật 12/3".',
        link: '/people',
        read: false,
        createdAt: now.toISOString(),
      },
    ],
    funds: [],
  }
}
