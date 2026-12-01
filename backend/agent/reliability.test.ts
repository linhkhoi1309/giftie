import type { Message } from '@aws-sdk/client-bedrock-runtime'
import { describe, expect, it } from 'vitest'
import type { AgentEvent, UiBlock, UserProfile } from '../../src/shared/contracts'
import { backoffMs, systemBlocks } from './converse'
import { rateBucket, retentionTtl } from './guards'
import { runTurn, type Converse, type Nudge } from './loop'
import { nudgesFor, showSearchedGifts, userTexts } from './nudges'
import { messageLanguage } from './preflight'
import { fixedPrompt, systemPrompt } from './prompt'
import { matchRecipient, namedRecipient, pickFund, tools, type AnyTool, type ToolCtx } from './tools'

const profile = (over: Partial<UserProfile> = {}): UserProfile => ({
  id: 'khoi',
  name: 'Khôi',
  persona: 'solo',
  language: 'vi',
  walletBalance: 5_000_000,
  txnCap: 2_000_000,
  monthlyCap: 5_000_000,
  monthSpent: 0,
  monthlyGiftBudget: 1_500_000,
  timeOffsetDays: 0,
  today: '2026-11-28',
  toneSamples: [],
  onboarded: true,
  ...over,
})

describe('prompt caching (B4.11b)', () => {
  const names = tools.map((t) => t.name)

  it('keeps the fixed part identical for every user and day, so one cache serves everyone', () => {
    const a = systemPrompt(profile(), {}, names)
    const b = systemPrompt(profile({ id: 'lan', name: 'Lan', today: '2026-12-25', monthSpent: 900_000 }), {}, names)
    expect(a[0]).toBe(b[0])
    expect(a[0]).toBe(fixedPrompt(names))
    expect(a[1]).not.toBe(b[1])
    expect(a[0]).not.toMatch(/Khôi|2026-11-28|2\.000\.000/)
    expect(a[1]).toMatch(/Khôi.*2026-11-28/s)
  })

  it('numbers the workflow steps in order and mentions every money tool', () => {
    const steps = [...fixedPrompt(names).matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
    expect(steps).toEqual(steps.map((_, i) => i + 1))
    for (const t of ['request_approval', 'request_transfer_approval', 'create_group_fund', 'create_occasion'])
      expect(fixedPrompt(names)).toContain(t)
  })

  it('puts the cache point between the fixed and the per-user text, only when caching is on', () => {
    expect(systemBlocks(['F', 'U'], true)).toEqual([{ text: 'F' }, { cachePoint: { type: 'default' } }, { text: 'U' }])
    expect(systemBlocks(['F', 'U'], false)).toEqual([{ text: 'F\n\nU' }])
    expect(systemBlocks('S', true)).toEqual([{ text: 'S' }])
  })
})

describe('time budget and retries (B4.11e)', () => {
  const ctx: ToolCtx = { userId: 'khoi', profile: profile(), lang: 'vi', conversationId: 'c1', userMessage: 'hi' }
  const slow: AnyTool = {
    name: 'slow',
    description: 'slow',
    input: { type: 'object', properties: {} },
    label: () => 'Chờ',
    run: async () => ({ result: {}, summary: 'ok' }),
  }

  it('stops starting model calls after the deadline, says so and keeps what was shown', async () => {
    let t = 0
    const converse: Converse = async () => ({
      message: { role: 'assistant', content: [{ toolUse: { toolUseId: `t${t}`, name: 'slow', input: {} } }] },
      stopReason: 'tool_use',
      usage: { inputTokens: 1000, outputTokens: 50, cacheReadInputTokens: 900 },
    })
    const events: AgentEvent[] = []
    const messages: Message[] = [{ role: 'user', content: [{ text: 'hi' }] }]
    const r = await runTurn({
      converse,
      tools: [slow],
      system: ['F', 'U'],
      messages,
      ctx,
      emit: (e) => events.push(e),
      now: () => (t += 10_000),
      deadline: 45_000, // each tool run reads the clock twice: model calls start at 0, 30 s, then 60 s is too late
    })
    expect(r.outOfTime).toBe(true)
    expect(r.modelCalls).toBe(2)
    expect(r.usage).toMatchObject({ inputTokens: 2000, outputTokens: 100, cacheReadInputTokens: 1800 })
    expect(events.at(-1)).toMatchObject({ type: 'message', text: expect.stringContaining('lâu hơn bình thường') })
  })

  it('says one line in the message’s language when the gift cards came with no text', async () => {
    const cards: AnyTool = {
      ...slow,
      name: 'cards',
      run: async () => ({ result: {}, summary: 'ok', blocks: [{ blockId: 'g', kind: 'gift_options', options: [] }] }),
    }
    let call = 0
    const converse: Converse = async () =>
      call++
        ? { message: { role: 'assistant', content: [{ text: 'Bộ trà 450.000₫' }] }, stopReason: 'end_turn' }
        : { message: { role: 'assistant', content: [{ toolUse: { toolUseId: 't', name: 'cards', input: {} } }] }, stopReason: 'tool_use' }
    const r = await runTurn({
      converse,
      tools: [cards],
      system: ['F', 'U'],
      messages: [{ role: 'user', content: [{ text: 'hi' }] }],
      ctx: { ...ctx, userMessage: 'What should I get my mom for her birthday, around 500k?' },
      emit: () => {},
      filterText: (t) => (/₫/.test(t) ? '' : t),
    })
    expect(r.text).toBe('Here are a few ideas. Which one do you like?')
  })

  it('backs off with jitter: 400–800 ms, then 1.2–2 s', () => {
    expect(backoffMs(0, () => 0)).toBe(400)
    expect(backoffMs(0, () => 1)).toBe(800)
    expect(backoffMs(1, () => 0)).toBe(1200)
    expect(backoffMs(1, () => 1)).toBeCloseTo(2004)
  })

  it('counts turns per UTC hour and keeps chats for 30 days', () => {
    expect(rateBucket(new Date('2026-11-28T03:59:59Z'))).toBe('2026-11-28T03')
    const now = new Date('2026-11-28T00:00:00Z')
    expect(retentionTtl(now) - now.getTime() / 1000).toBe(30 * 86_400)
  })
})

describe('nudges', () => {
  const price: UiBlock = { blockId: 'p', kind: 'price_breakdown', lines: [{ label: 'Phí giao hàng', amount: 20_000 }], total: 1, saved: 0 }

  // The tool a nudge forces on the next call (undefined for a plain text reminder or no nudge)
  const forced = (n: Nudge | undefined) => (typeof n === 'object' ? n.tool : undefined)

  it('asks for gift cards after a search, the slot picker for a parcel, and the approval after a slot pick', () => {
    expect(forced(showSearchedGifts({ toolsUsed: ['search_catalog'], blocks: [] }))).toBe('present_options')
    expect(forced(showSearchedGifts({ toolsUsed: ['optimize_vouchers'], blocks: [price] }))).toBe('get_delivery_slots')
    expect(forced(nudgesFor('Giao T2, 30/11, 09:00–11:00')({ toolsUsed: [], blocks: [] }))).toBe('request_approval')
    expect(nudgesFor('Giao T2, 30/11, 09:00–11:00')({ toolsUsed: ['request_approval'], blocks: [] })).toBeUndefined()
  })

  it('saves a person the user asks to add, and leaves other "thêm/lưu" messages alone', () => {
    expect(forced(nudgesFor('Thêm bạn Hoa vào danh bạ nhé, sinh nhật 12/3')({ toolsUsed: [], blocks: [] }))).toBe('save_recipient')
    expect(forced(nudgesFor('Ừ lưu chị Ngọc giúp mình')({ toolsUsed: ['list_recipients'], blocks: [] }))).toBe('save_recipient')
    expect(forced(nudgesFor('Add Hoa to my people')({ toolsUsed: [], blocks: [] }))).toBe('save_recipient')
    expect(nudgesFor('Thêm bạn Hoa nhé')({ toolsUsed: ['save_recipient'], blocks: [] })).toBeUndefined()
    expect(nudgesFor('Thêm thiệp cho mẹ nhé')({ toolsUsed: [], blocks: [] })).toBeUndefined()
    expect(nudgesFor('Lưu ý mẹ dị ứng phấn hoa')({ toolsUsed: [], blocks: [] })).toBeUndefined()
  })

  it('makes Nova do the step it announced instead of ending the turn', () => {
    const ask = nudgesFor('Mua máy massage cổ vai gáy tặng vợ')
    expect(forced(ask({ toolsUsed: [], blocks: [], text: 'Hùng ơi, mình sẽ tìm kiếm ngay cho bạn.' }))).toBe('search_catalog')
    const tung = nudgesFor('Sinh nhật Tùng, tặng gì tầm 300k?')
    expect(forced(tung({ toolsUsed: ['list_recipients'], blocks: [], text: 'Mình sẽ xem thông tin của Tùng.' }))).toBe('search_catalog')
    expect(nudgesFor('Chào Giftie')({ toolsUsed: [], blocks: [], text: 'Chào bạn! Mình giúp gì được?' })).toBeUndefined()
    const shown: UiBlock = { blockId: 'g', kind: 'gift_options', options: [] }
    expect(ask({ toolsUsed: ['search_catalog', 'present_options'], blocks: [shown], text: 'Mình sẽ gợi ý thêm nếu cần.' })).toBeUndefined()
  })

  it('turns the card’s "send money with it" message into the transfer approval', () => {
    expect(forced(nudgesFor('Gửi thiệp này kèm 500.000₫ cho Mẹ')({ toolsUsed: [], blocks: [] }))).toBe('request_transfer_approval')
    expect(forced(nudgesFor('Send this card with 500.000₫ to Mom')({ toolsUsed: ['list_recipients'], blocks: [] }))).toBe(
      'request_transfer_approval',
    )
    expect(nudgesFor('Gửi thiệp này kèm 500.000₫ cho Mẹ')({ toolsUsed: ['request_transfer_approval'], blocks: [] })).toBeUndefined()
  })

  it('prices a picked gift, even one over the caps, instead of a text reply', () => {
    expect(forced(nudgesFor('Lấy máy massage đó')({ toolsUsed: [], blocks: [] }))).toBe('optimize_vouchers')
    expect(forced(nudgesFor("I'll take the tea set")({ toolsUsed: [], blocks: [] }))).toBe('optimize_vouchers')
    expect(nudgesFor('Lấy máy massage đó')({ toolsUsed: ['optimize_vouchers'], blocks: [] })).toBeUndefined()
    expect(nudgesFor('Mua máy massage tặng vợ')({ toolsUsed: [], blocks: [] })).toBeUndefined() // a request, not a pick
  })

  it('leaves a group fund alone: its card replaces the gift cards', () => {
    const fund: UiBlock = { blockId: 'f', kind: 'group_fund', fundId: 'x', title: 't', collected: 0, target: 1, shareUrl: '/g/x', deadline: 'd' }
    expect(showSearchedGifts({ toolsUsed: ['search_catalog', 'create_group_fund'], blocks: [fund] })).toBeUndefined()
  })

  it('finishes the order when the user answers "where to?" with an address after a slot pick', () => {
    const pick = 'Giao Thứ 2, 30/11, 09:00–11:00'
    expect(forced(nudgesFor('Giao tới 88 Nguyễn Trãi, Quận 1, TP.HCM', [pick])({ toolsUsed: [], blocks: [] }))).toBe(
      'request_approval',
    )
    expect(nudgesFor('Quận 1, TP.HCM có gì hay?', ['Chào'])({ toolsUsed: [], blocks: [] })).toBeUndefined()
  })

  it('creates the fund when the gift is picked after a group ask, without asking who is in', () => {
    const ask = 'Cả nhóm muốn góp tiền mua quà mừng cưới Hải, tầm 1,5 triệu'
    expect(forced(nudgesFor('Lấy Bộ nồi', [ask])({ toolsUsed: [], blocks: [] }))).toBe('create_group_fund')
    expect(forced(nudgesFor('Lấy Bộ nồi', ['Sinh nhật mẹ, tầm 500k'])({ toolsUsed: [], blocks: [] }))).toBe('optimize_vouchers')
    expect(userTexts([{ role: 'user', content: [{ text: ask }, { text: '(Note from the Giftie app, not the user: …)' }] }])).toEqual([ask])
  })

  it('makes a group gift show gifts before asking for members, and keeps it out of the solo checkout', () => {
    const start = nudgesFor('Cả nhóm muốn góp tiền mua quà mừng cưới Hải, tầm 1,5 triệu')
    expect(forced(start({ toolsUsed: [], blocks: [] }))).toBe('search_catalog')
    expect(forced(start({ toolsUsed: ['search_catalog'], blocks: [] }))).toBe('present_options')
    const pick = nudgesFor('Lấy Bộ nồi. Nhóm gồm Long, Vy, Thắng, Hoa, Nam')
    expect(forced(pick({ toolsUsed: [], blocks: [] }))).toBe('create_group_fund')
    expect(pick({ toolsUsed: ['optimize_vouchers'], blocks: [price] })).toMatch(/create_group_fund/)
    const card: UiBlock = { blockId: 'f', kind: 'group_fund', fundId: 'x', title: 't', collected: 0, target: 1, shareUrl: '/g/x', deadline: 'd' }
    expect(pick({ toolsUsed: ['create_group_fund'], blocks: [card] })).toBeUndefined()
    expect(forced(pick({ toolsUsed: ['create_group_fund'], blocks: [] }))).toBe('create_group_fund') // it failed: retry
    expect(nudgesFor('Quỹ sinh nhật anh Minh góp tới đâu rồi?')({ toolsUsed: ['get_group_fund'], blocks: [] })).toBeUndefined()
    // A solo gift with no tools still gets no nudge
    expect(nudgesFor('Chào Giftie')({ toolsUsed: [], blocks: [] })).toBeUndefined()
  })
})

describe('message language', () => {
  it('tells English from Vietnamese, and stays out of short or unaccented messages', () => {
    expect(messageLanguage('What should I get my mom for her birthday, around 500k?')).toBe('en')
    expect(messageLanguage('Mua quà cho mẹ')).toBe('vi')
    expect(messageLanguage('ok')).toBeUndefined()
    expect(messageLanguage('mua qua cho me')).toBeUndefined()
  })
})

describe('namedRecipient', () => {
  const people = [{ name: 'Tùng' }, { name: 'Mẹ' }, { name: 'Anh Tuấn' }]
  it('finds the one saved person a message names, as a whole word', () => {
    expect(namedRecipient(people, 'Sinh nhật Tùng, tặng gì tầm 300k?')).toEqual({ name: 'Tùng' })
    expect(namedRecipient(people, 'quà cho anh tuấn')).toEqual({ name: 'Anh Tuấn' })
    expect(namedRecipient(people, 'Tùng và mẹ')).toBeUndefined() // two people: don't guess
    expect(namedRecipient(people, 'Tặng gì cho người yêu?')).toBeUndefined()
    expect(namedRecipient(people, 'Tungsten')).toBeUndefined()
  })
})

describe('pickFund', () => {
  const minh = { title: 'Sinh nhật anh Minh 🎂', status: 'collecting' as const }
  const thao = { title: 'Chia tay chị Thảo 👋', status: 'collecting' as const }
  it('picks the fund the user names, or the only open one', () => {
    expect(pickFund([minh, thao], 'Quỹ sinh nhật anh Minh góp tới đâu rồi?')).toBe(minh)
    expect(pickFund([minh, thao], 'quy chia tay chi thao the nao')).toBe(thao)
    expect(pickFund([minh, thao], 'Các quỹ sao rồi?')).toBeUndefined()
    expect(pickFund([minh, { ...thao, status: 'ordered' as const }], 'Quỹ sao rồi?')).toBe(minh)
  })
})

describe('matchRecipient (guessed recipient ids)', () => {
  const people = [
    { id: 'r-ngan', name: 'Ngân', relationship: 'wife', kinshipTerm: 'em' },
    { id: 'r-tuan', name: 'Anh Tuấn', relationship: 'client', kinshipTerm: 'anh' },
    { id: 'r-me', name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' },
  ]
  it('finds the saved person a guess or the message points to', () => {
    expect(matchRecipient(people, 'wife', 'Lấy máy massage đó')?.id).toBe('r-ngan')
    expect(matchRecipient(people, 'vợ', '')?.id).toBe('r-ngan')
    expect(matchRecipient(people, 'r-ngân', '')?.id).toBe('r-ngan')
    expect(matchRecipient(people, 'recipient-1', 'Mua máy massage tặng vợ')?.id).toBe('r-ngan')
    expect(matchRecipient(people, 'anh tuan', '')?.id).toBe('r-tuan')
    expect(matchRecipient(people, 'mom', '')?.id).toBe('r-me')
  })
  it('passes an unclear guess on', () => {
    expect(matchRecipient(people, 'friend', 'quà cho bạn')).toBeUndefined()
  })
})
