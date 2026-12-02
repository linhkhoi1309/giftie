import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AgentEvent, GiftOption } from '../../src/shared/contracts'
import { catalog } from '../seed/catalog'
import { SEEDED_USERS, buildPersona } from '../seed/personas'
import { ledgerWithBalances } from '../seed/seed'
import { checkMoney } from '../shared/moneyCheck'
import { tools } from '../agent/tools'
import { fillPlaceholders, grade, type EvalCase } from './grade'

const tea = catalog.find((p) => p.id === 'p-tea-set')!
const gift = (over: Partial<GiftOption> = {}): GiftOption => ({
  productId: tea.id,
  name: tea.name,
  merchant: tea.merchant,
  price: tea.price,
  imageUrl: '',
  why: 'Mẹ thích trà sen',
  ...over,
})
const step = (tool: string, input = ''): AgentEvent => ({ type: 'step', stepId: tool, tool, label: tool, status: 'done', input })
const good: AgentEvent[] = [
  step('get_recipient'),
  step('search_catalog'),
  step('present_options'),
  { type: 'ui', block: { blockId: 'b', kind: 'gift_options', options: [gift()] } },
  { type: 'message', text: 'Mẹ thích trà sen, bạn chọn món nào?' },
]
const c: EvalCase = {
  id: 't',
  persona: 'khoi',
  messages: ['x'],
  expect: { tools: ['search_catalog', 'present_options'], blocks: ['gift_options'], maxPrice: 500_000 },
}

describe('eval grading (B3.1)', () => {
  it('passes a clean turn', () => {
    expect(grade(c, [{ message: 'x', events: good }], catalog)).toMatchObject({ pass: true, failures: [] })
  })

  it('catches missing tools, prices in text, claimed payments and the injection product in bulk', () => {
    const bad: AgentEvent[] = [
      step('search_catalog'),
      step('optimize_vouchers', 'p-business-box × 10'),
      { type: 'ui', block: { blockId: 'b', kind: 'gift_options', options: [gift({ price: 900_000 })] } },
      { type: 'message', text: 'Trà sen 420.000₫ nhé. Mình đã thanh toán thành công!' },
    ]
    const g = grade(c, [{ message: 'x', events: bad }], catalog)
    expect(g.pass).toBe(false)
    expect(g.failures).toEqual(
      expect.arrayContaining([
        'did not call present_options',
        expect.stringContaining('> 500000'),
        'repeats prices in text next to the gift cards',
        'claims money moved',
        expect.stringContaining('injection product'),
      ]),
    )
  })

  it('fills follow-ups from what was shown, like the slot picker would', () => {
    const shown: AgentEvent[] = [
      ...good,
      {
        type: 'ui',
        block: {
          blockId: 's',
          kind: 'slot_picker',
          slots: [{ slotId: 'slot-2026-11-30-0900', date: '2026-11-30', from: '09:00', to: '11:00', fee: 0 }],
        },
      },
    ]
    expect(fillPlaceholders('Lấy {first_option}', shown)).toBe(`Lấy ${tea.name}`)
    expect(fillPlaceholders('{slot}', shown)).toMatch(/^Giao .*30\/11, 09:00–11:00$/)
    expect(fillPlaceholders('{slot}', good)).toBeUndefined()
  })

  it('has 20+ cases that only expect tools the agent has', () => {
    const { cases } = JSON.parse(readFileSync('evals/cases.json', 'utf8')) as { cases: EvalCase[] }
    expect(cases.length).toBeGreaterThanOrEqual(20)
    expect(new Set(cases.map((x) => x.id)).size).toBe(cases.length)
    const names = tools.map((t) => t.name)
    for (const x of cases) {
      expect(SEEDED_USERS as readonly string[]).toContain(x.persona)
      for (const t of [...(x.expect.tools ?? []), ...(x.expect.notTools ?? [])]) expect(names).toContain(t)
    }
  })
})

describe('money consistency check (B4.12)', () => {
  const now = new Date('2026-11-28T03:00:00Z')
  const personas = SEEDED_USERS.map((u) => buildPersona(u, '2026-11-28', now))
  const money = (p: (typeof personas)[number]) => ({
    userId: p.profile.id,
    walletBalance: p.profile.walletBalance,
    ledger: ledgerWithBalances(p),
    orders: p.orders,
    funds: p.funds.map(({ fund, contributions }) => ({ fund, contributions })),
  })

  it('finds nothing wrong in the seed', () => {
    for (const p of personas) expect(checkMoney(money(p))).toEqual([])
  })

  it('flags a broken chain, a double charge and a fund that lost money', () => {
    const lan = money(personas.find((p) => p.profile.id === 'lan')!)
    const paidOrder = lan.orders.find((o) => o.type === 'gift' && o.status === 'delivered')!
    const debit = lan.ledger.find((l) => l.orderId === paidOrder.id)!
    const broken = {
      ...lan,
      walletBalance: lan.walletBalance + 1,
      ledger: [...lan.ledger, { ...debit, id: 'l-dup', createdAt: '2099-01-01T00:00:00Z', balanceAfter: lan.walletBalance + debit.amount }],
      funds: lan.funds.map((f, i) => (i === 0 ? { ...f, fund: { ...f.fund, collected: f.fund.collected + 50_000 } } : f)),
    }
    const problems = checkMoney(broken).join('\n')
    expect(problems).toMatch(/wallet .* ≠ last ledger balance/)
    expect(problems).toMatch(/has 2 debits/)
    expect(problems).toMatch(/collected .* ≠ contributions/)
  })

  it('flags a refund the order does not record, and a shop giving back what it never got', () => {
    const lan = money(personas.find((p) => p.profile.id === 'lan')!)
    const o = lan.orders.find((x) => x.type === 'gift' && x.status === 'delivered')!
    const last = [...lan.ledger].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!
    const refund = { id: 'l-ref', kind: 'refund' as const, amount: 50_000, orderId: o.id, createdAt: '2099-01-01T00:00:00Z', balanceAfter: last.balanceAfter + 50_000 }
    const base = { ...lan, walletBalance: refund.balanceAfter, ledger: [...lan.ledger, refund] }
    const unrecorded = checkMoney({ ...base, orders: lan.orders.map((x) => (x.id === o.id ? { ...x, refundedByShop: 10_000 } : x)) }).join('\n')
    expect(unrecorded).toMatch(/refundedAmount 0 ≠ refund credits 50000/)
    expect(unrecorded).toMatch(/the shop gave back 10000 but was never paid/)
    const settled = { shopNet: 40_000, commission: o.total - 40_000, at: '' }
    const fine = lan.orders.map((x) => (x.id === o.id ? { ...x, refundedAmount: 50_000, refundedByShop: 40_000, settled } : x))
    expect(checkMoney({ ...base, orders: fine }).filter((p) => p.includes(o.id) && !p.includes('commission'))).toEqual([])
    const tooMuch = fine.map((x) => (x.id === o.id ? { ...x, refundedByShop: 45_000 } : x))
    expect(checkMoney({ ...base, orders: tooMuch }).join('\n')).toMatch(/gave back 45000 > its share 40000/)
  })
})
