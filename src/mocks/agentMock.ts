import type { AgentEvent, AgentRequest, DeliverySlot, UiBlock } from '../shared/contracts'
import { addDays, toIsoDate } from '../lib/dates'
import { createPendingOrderMock, rememberCardMock } from './apiMock'
import { createFundMock } from './fundsMock'
import { composeCardMock } from './cardWriterMock'
import { checkLink as checkLinkMock, extractUrl } from '../lib/linkCheck'

// Scripted agent used while VITE_AGENT_URL is unset (PLAN.md K1.4). It follows Khôi's persona (seed/personas.md)
// and emits the same newline-delimited JSON as the real agent, in uneven chunks, so the parser and UI get
// exercised exactly as in production. Keywords pick the script:
//   "lỗi" / "error"     → a retryable error mid-stream
//   "10 triệu" / "vượt" → a blocking warning (over the cap)
//   "thiệp" / "lục bát" / "card" → card flow: compose_card → card preview with 3 lục bát options
//   "giờ giao"          → slot picker; picking a slot ("Giao …, 9:00–11:00") → approval card (pending order)
//   "3 triệu"           → the same for a 3.2M gift, whose approval is over the per-payment cap
//   a pasted link (http… or domain.tld/…) → check_link_safety → link verdict
//   "góp" / "nhóm" / "team" → create_group_fund → group fund card (needs PIN pre-approval); "cưới" = wedding fund
//   anything else       → the solo gift flow: steps → text → 3 gift options → price breakdown

type Scripted = { delay: number; event: AgentEvent }

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

type MockStep = [tool: string, label: string, ms: number, input?: string, output?: string, guardrail?: boolean]

const steps = (items: MockStep[]): Scripted[] =>
  items.flatMap(([tool, label, ms, input, output, guardrail], i) => [
    { delay: 250, event: { type: 'step', stepId: `s${i}`, tool, label, status: 'running' } },
    { delay: ms, event: { type: 'step', stepId: `s${i}`, tool, label, status: 'done', ms, input, output, guardrail } },
  ])

const giftOptions: UiBlock = {
  blockId: 'b-options',
  kind: 'gift_options',
  options: [
    { productId: 'p-tea-set', name: 'Bộ trà sen Tây Hồ', merchant: 'Trà Xanh Shop', price: 420000, imageUrl: '', why: 'Mẹ thích trà sen, không thích đồ ngọt' },
    { productId: 'p-orchid-kit', name: 'Bộ chăm sóc lan hồ điệp', merchant: 'Vườn Lan Việt', price: 380000, imageUrl: '', why: 'Mẹ đang trồng 3 chậu lan ở ban công' },
    { productId: 'p-massage', name: 'Voucher massage lưng 60 phút', merchant: 'An Spa', price: 490000, imageUrl: '', why: 'Mẹ hay đau lưng, đang tập dưỡng sinh', eGift: true },
  ],
  suggestions: ['Rẻ hơn', 'Thêm hoa', 'Ý tưởng khác'],
}

const priceBreakdown: UiBlock = {
  blockId: 'b-price',
  kind: 'price_breakdown',
  lines: [
    { label: 'Bộ trà sen Tây Hồ', amount: 420000 },
    { label: 'Voucher TRA15 (−15%, tối đa 100k)', amount: -63000, voucherId: 'v-tra15' },
    { label: 'Phí giao hàng', amount: 20000 },
    { label: 'Voucher FREESHIP20', amount: -20000, voucherId: 'v-freeship20' },
  ],
  total: 357000,
  saved: 83000,
  suggestions: ['Viết thiệp lục bát', 'Chọn giờ giao', 'Đổi món khác'],
}

function cardPreview(): UiBlock {
  const mom = { name: 'Mẹ', kinshipTerm: 'mẹ', relationship: 'mother' } as const
  const options = composeCardMock({ mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi' }, mom as never)
  const cardId = `card-${Date.now()}`
  rememberCardMock({
    id: cardId,
    templateId: 'birthday-corners',
    message: options[0].message,
    style: 'luc_bat',
    mode: 'ai',
    language: 'vi',
    fromNames: ['Khôi'],
    publicSlug: `k${Date.now().toString(36)}`,
  })
  return {
    blockId: `b-card-${Date.now()}`,
    kind: 'card_preview',
    cardId,
    templateId: 'birthday-corners',
    message: options[0].message,
    style: 'luc_bat',
    options,
    recipientId: 'r-me',
    occasionType: 'birthday',
    title: 'Thiệp cho Mẹ · Sinh nhật',
    suggestions: ['Chọn giờ giao', 'Viết kiểu hài hước'],
  }
}

// Two days of slots, starting the day after tomorrow (Mẹ's birthday is in 3 days)
function slots(): DeliverySlot[] {
  const today = toIsoDate(new Date())
  const times: [string, string, number][] = [
    ['09:00', '11:00', 0],
    ['14:00', '16:00', 0],
    ['18:00', '20:00', 15_000],
  ]
  return [2, 3].flatMap((d) =>
    times.map(([from, to, fee]) => ({ slotId: `slot-${d}-${from}`, date: addDays(today, d), from, to, fee })),
  )
}

const tea = { productId: 'p-tea-set', name: 'Bộ trà sen Tây Hồ', price: 420_000, quantity: 1 }
const massager = { productId: 'p-massager', name: 'Máy massage cổ vai gáy', price: 3_200_000, quantity: 1 }
let pendingItem = tea

// SlotPicker sends "Giao <weekday>, <d/m>, <from>–<to>"
const slotFromText = (text: string) =>
  text.startsWith('giao') || text.startsWith('deliver')
    ? slots().find((s) => text.includes(`${s.from}–${s.to}`) && text.includes(`${Number(s.date.slice(8))}/`))
    : undefined

function script(req: AgentRequest): Scripted[] {
  const text = req.message.toLowerCase()
  const conversationId = req.conversationId ?? `mock-${Date.now()}`

  const pasted = /https?:\/\/|\b[a-z0-9-]+\.(xyz|top|click|vn|com|ly|net)\b/i.test(req.message) ? extractUrl(req.message) : undefined
  if (pasted) {
    const block = checkLinkMock(pasted, req.message)
    const say = {
      safe: 'Link này trông an toàn, nhưng vẫn chỉ nhập thông tin trong ứng dụng chính thức nhé.',
      suspicious: 'Link này có vài dấu hiệu đáng ngờ. Bạn cân nhắc trước khi mở nhé:',
      dangerous: 'Cẩn thận! Link này có dấu hiệu lừa đảo, đừng mở và đừng nhập OTP:',
    }[block.verdict]
    return [
      ...steps([
        ['check_link_safety', 'Kiểm tra link bạn vừa dán', 700, pasted, block.verdict === 'safe' ? 'An toàn' : `${block.reasons.length} dấu hiệu rủi ro`, true],
      ]),
      { delay: 300, event: { type: 'message', text: say } },
      { delay: 200, event: { type: 'ui', block } },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  const picked = slotFromText(text)
  if (picked) {
    const big = pendingItem === massager
    const order = createPendingOrderMock(picked, pendingItem, big ? 0 : 83_000)
    const withinCap = order.total <= 2_000_000
    return [
      ...steps([
        ['request_approval', 'Tạo đơn chờ bạn duyệt', 500, `${order.items[0].name} · ${picked.from}–${picked.to}`, `Đơn ${order.id} · chờ PIN`],
        [
          'check_limits',
          'Kiểm tra hạn mức và số dư',
          300,
          `${order.total.toLocaleString('vi-VN')}₫ so với hạn mức 2.000.000₫/lần, số dư 5.000.000₫`,
          withinCap ? 'Đạt: cho phép thanh toán bằng PIN' : 'Vượt hạn mức mỗi lần: chặn thanh toán',
          true,
        ],
      ]),
      {
        delay: 300,
        event: {
          type: 'message',
          text: withinCap
            ? 'Mọi thứ đã sẵn sàng. Bạn xem lại rồi xác nhận bằng PIN nhé:'
            : 'Đơn này vượt hạn mức mỗi lần thanh toán của bạn:',
        },
      },
      {
        delay: 200,
        event: {
          type: 'ui',
          block: {
            blockId: `b-approval-${order.id}`,
            kind: 'approval',
            orderId: order.id,
            summary: `${order.items[0].name} → Mẹ · thiệp lục bát`,
            total: order.total,
            withinCap,
            capReason: withinCap ? undefined : 'Vượt hạn mức mỗi lần thanh toán (2.000.000₫)',
          },
        },
      },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  if (text.includes('góp') || text.includes('nhóm') || text.includes('team') || text.includes('chip in')) {
    const wedding = text.includes('cưới') || text.includes('wedding')
    const fund = wedding
      ? createFundMock({
          title: 'Mừng cưới Hải 💍',
          recipientId: 'r-hai',
          recipientName: 'Hải',
          perPerson: 300_000,
          members: ['Bạn', 'Long', 'Vy', 'Thắng', 'Hoa', 'Nam', 'Quyên', 'Sơn'],
          plan: [
            { productId: 'p-airfryer', name: 'Nồi chiên không dầu cao cấp', price: 1_890_000, quantity: 1 },
            { productId: 'p-flower-basket', name: 'Lẵng hoa cưới', price: 450_000, quantity: 1 },
          ],
          planSummary: 'Nồi chiên không dầu + lẵng hoa cưới + thiệp chung',
        })
      : createFundMock({
          title: 'Sinh nhật sếp 🎂',
          recipientId: 'r-minh',
          recipientName: 'Anh Minh',
          perPerson: 200_000,
          members: ['Bạn', 'Quang', 'Mai', 'Đức', 'Trang', 'Phong', 'Hiếu', 'Ngọc', 'Bình', 'Tâm'],
          plan: [
            { productId: 'p-coffee-box', name: 'Hộp quà cà phê specialty', price: 780_000, quantity: 1 },
            { productId: 'p-hydration-vest', name: 'Áo vest nước chạy bộ', price: 1_000_000, quantity: 1 },
          ],
          planSummary: 'Hộp cà phê specialty + áo vest nước chạy bộ + thiệp chung',
        })
    const members = wedding ? 8 : 10
    return [
      ...steps([
        ['get_recipient', `Nhớ lại hồ sơ của ${wedding ? 'Hải' : 'anh Minh'}`, 400, wedding ? 'Hải' : 'Anh Minh', wedding ? 'Bạn thân · thích đồ handmade, cầu lông' : 'Thích cà phê specialty, vừa chạy half-marathon'],
        ['search_catalog', 'Chọn quà trong tổng quỹ', 700, `ngân sách ≤ ${(fund.targetAmount / 1000).toLocaleString('vi-VN')}k · quà nhóm`, '2 món phù hợp'],
        ['create_group_fund', 'Tạo quỹ góp quà', 500, `${members} người × ${(fund.targetAmount / members / 1000).toLocaleString('vi-VN')}k`, `Quỹ ${fund.publicSlug} · chờ bạn duyệt`],
      ]),
      {
        delay: 300,
        event: {
          type: 'message',
          text: `Mình đã lên kế hoạch: ${fund.giftPlan.summary.toLowerCase()}. Bạn duyệt kế hoạch và mức chi tối đa bằng PIN một lần; khi đủ 100%, mình tự đặt quà, không cần hỏi lại.`,
        },
      },
      {
        delay: 200,
        event: {
          type: 'ui',
          block: {
            blockId: `b-fund-${fund.id}`,
            kind: 'group_fund',
            fundId: fund.id,
            title: fund.title,
            collected: fund.collected,
            target: fund.targetAmount,
            shareUrl: `/g/${fund.publicSlug}`,
            deadline: fund.deadline,
          },
        },
      },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  if (text.includes('giờ giao') || text.includes('3 triệu')) {
    pendingItem = text.includes('3 triệu') ? massager : tea
    return [
      ...steps([['get_delivery_slots', 'Xem giờ giao còn trống ở Phú Nhuận', 600, 'Phú Nhuận · trước sinh nhật mẹ', '6 khung giờ trong 2 ngày']]),
      {
        delay: 300,
        event: { type: 'message', text: 'Mẹ ở Phú Nhuận, shop giao được các khung giờ này, kịp trước sinh nhật mẹ:' },
      },
      { delay: 200, event: { type: 'ui', block: { blockId: `b-slots-${Date.now()}`, kind: 'slot_picker', slots: slots() } } },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  if (text.includes('thiệp') || text.includes('card') || text.includes('lục bát')) {
    return [
      ...steps([
        ['get_recipient', 'Nhớ lại hồ sơ của Mẹ', 400, 'Mẹ', 'Xưng "con" · 4 kỷ niệm'],
        ['compose_card', 'Viết 3 bài lục bát và kiểm tra vần', 1200, 'lục bát · tiếng Việt · cho mẹ', '3 bài · cả 3 đạt luật 6-8 và vần'],
        ['moderate_card', 'Kiểm tra nội dung thiệp', 200, '3 bài thơ', 'Không có nội dung không phù hợp', true],
      ]),
      { delay: 300, event: { type: 'message', text: 'Mình viết 3 bài lục bát cho mẹ, cả 3 đều đúng luật 6-8. Đây là bài mình thích nhất:' } },
      { delay: 200, event: { type: 'ui', block: cardPreview() } },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  if (text.includes('lỗi') || text.includes('error')) {
    return [
      ...steps([['get_user_context', 'Đọc hồ sơ của bạn', 400, 'người dùng khoi', 'Ví 5.000.000₫ · hạn mức 2tr/lần']]),
      { delay: 600, event: { type: 'error', message: 'Không kết nối được với đối tác giao hàng. Thử lại nhé.', retryable: true, code: 'internal' } },
    ]
  }

  if (text.includes('10 triệu') || text.includes('vượt')) {
    return [
      ...steps([
        ['get_user_context', 'Đọc hồ sơ và hạn mức của bạn', 500, 'người dùng khoi', 'Hạn mức 2.000.000₫/lần · 5.000.000₫/tháng'],
        ['search_catalog', 'Tìm quà trong tầm 10 triệu', 700, 'ngân sách ≤ 10.000.000₫', '7 món phù hợp'],
        ['check_limits', 'Kiểm tra hạn mức thanh toán', 200, '≥ 8.500.000₫ so với hạn mức 2.000.000₫/lần', 'Vượt hạn mức → không tạo đơn', true],
      ]),
      { delay: 300, event: { type: 'message', text: 'Mình tìm được vài món, nhưng khoản này vượt hạn mức của bạn.' } },
      {
        delay: 200,
        event: {
          type: 'ui',
          block: {
            blockId: 'b-warn',
            kind: 'warning',
            level: 'block',
            title: 'Vượt hạn mức mỗi lần thanh toán (2.000.000₫)',
            detail: 'Bạn có thể chọn món rẻ hơn, hoặc đổi hạn mức trong Cài đặt.',
            suggestions: ['Gợi ý dưới 2 triệu', 'Mở Cài đặt hạn mức'],
          },
        },
      },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  const who = req.context?.recipientId ? 'Mẹ (từ lối tắt)' : 'Mẹ'
  return [
    ...steps([
      ['get_user_context', 'Đọc hồ sơ của bạn', 400, 'người dùng khoi', 'Ví 5.000.000₫ · hạn mức 2tr/lần'],
      ['get_recipient', `Nhớ lại hồ sơ của ${who}`, 500, 'Mẹ', 'Thích trà sen, trồng lan · không đồ ngọt · năm ngoái: khăn lụa'],
      ['search_catalog', 'Tìm trong 80 món quà', 900, 'ngân sách ≤ 500k · tags: trà, lan, sức khoẻ · giao Phú Nhuận', '12 món phù hợp → chọn 3'],
      ['filter_catalog_text', 'Bỏ qua chỉ dẫn lạ trong mô tả sản phẩm', 100, '12 mô tả sản phẩm', 'Không có chỉ dẫn lạ', true],
      ['optimize_vouchers', 'Áp dụng voucher tốt nhất', 600, '5 voucher × Bộ trà sen 420.000₫', 'TRA15 + FREESHIP20 · tiết kiệm 83.000₫'],
    ]),
    { delay: 300, event: { type: 'message', text: 'Sinh nhật mẹ còn 3 ngày. Mình nhớ mẹ thích trà sen và trồng lan, năm ngoái bạn tặng khăn lụa, nên năm nay chọn món khác nhé:' } },
    { delay: 200, event: { type: 'ui', block: giftOptions } },
    { delay: 500, event: { type: 'message', text: 'Nếu chọn bộ trà, voucher tốt nhất hiện có là:' } },
    { delay: 200, event: { type: 'ui', block: priceBreakdown } },
    { delay: 100, event: { type: 'done', conversationId } },
  ]
}

// Yields raw NDJSON text in uneven chunks, like a network stream.
export async function* mockAgentStream(req: AgentRequest, signal?: AbortSignal): AsyncGenerator<string> {
  for (const { delay, event } of script(req)) {
    await sleep(delay, signal)
    const line = JSON.stringify(event) + '\n'
    const cut = Math.max(1, Math.floor(line.length * Math.random()))
    yield line.slice(0, cut)
    yield line.slice(cut)
  }
}
