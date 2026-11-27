import type { AgentEvent, AgentRequest, UiBlock } from '../shared/contracts'
import { composeCardMock } from './cardWriterMock'

// Scripted agent used while VITE_AGENT_URL is unset (PLAN.md K1.4). It follows Khôi's persona (seed/personas.md)
// and emits the same newline-delimited JSON as the real agent, in uneven chunks, so the parser and UI get
// exercised exactly as in production. Keywords pick the script:
//   "lỗi" / "error"     → a retryable error mid-stream
//   "10 triệu" / "vượt" → a blocking warning (over the cap)
//   "thiệp" / "lục bát" / "card" → card flow: compose_card → card preview with 3 lục bát options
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

const steps = (items: [string, string, number][]): Scripted[] =>
  items.flatMap(([tool, label, ms], i) => [
    { delay: 250, event: { type: 'step', stepId: `s${i}`, tool, label, status: 'running' } },
    { delay: ms, event: { type: 'step', stepId: `s${i}`, tool, label, status: 'done', ms } },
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
  return {
    blockId: `b-card-${Date.now()}`,
    kind: 'card_preview',
    cardId: `card-${Date.now()}`,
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

function script(req: AgentRequest): Scripted[] {
  const text = req.message.toLowerCase()
  const conversationId = req.conversationId ?? `mock-${Date.now()}`

  if (text.includes('thiệp') || text.includes('card') || text.includes('lục bát')) {
    return [
      ...steps([
        ['get_recipient', 'Nhớ lại hồ sơ của Mẹ', 400],
        ['compose_card', 'Viết 3 bài lục bát và kiểm tra vần', 1200],
      ]),
      { delay: 300, event: { type: 'message', text: 'Mình viết 3 bài lục bát cho mẹ, cả 3 đều đúng luật 6-8. Đây là bài mình thích nhất:' } },
      { delay: 200, event: { type: 'ui', block: cardPreview() } },
      { delay: 100, event: { type: 'done', conversationId } },
    ]
  }

  if (text.includes('lỗi') || text.includes('error')) {
    return [
      ...steps([['get_user_context', 'Đọc hồ sơ của bạn', 400]]),
      { delay: 600, event: { type: 'error', message: 'Không kết nối được với đối tác giao hàng. Thử lại nhé.', retryable: true, code: 'internal' } },
    ]
  }

  if (text.includes('10 triệu') || text.includes('vượt')) {
    return [
      ...steps([
        ['get_user_context', 'Đọc hồ sơ và hạn mức của bạn', 500],
        ['search_catalog', 'Tìm quà trong tầm 10 triệu', 700],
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
      ['get_user_context', 'Đọc hồ sơ của bạn', 400],
      ['get_recipient', `Nhớ lại hồ sơ của ${who}`, 500],
      ['search_catalog', 'Tìm trong 80 món quà', 900],
      ['optimize_vouchers', 'Áp dụng voucher tốt nhất', 600],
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
