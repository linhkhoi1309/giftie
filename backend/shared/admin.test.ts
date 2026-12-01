import { describe, expect, it } from 'vitest'
import { buildPersona } from '../seed/personas'
import { ledgerWithBalances } from '../seed/seed'
import { type AccountData, summarize } from './admin'
import { isAdmin } from './auth'
import { userToday } from './clock'

const now = new Date('2026-12-03T03:00:00Z')
const today = userToday(0, now)

const account = (userId: string): AccountData => {
  const p = buildPersona(userId, today, now)
  return {
    userId,
    profile: p.profile,
    ledger: ledgerWithBalances(p),
    orders: p.orders,
    funds: p.funds.map(({ fund, contributions }) => ({ fund, contributions })),
    conversations: [],
    traces: [],
  }
}

describe('admin overview', () => {
  const accounts = ['khoi', 'lan', 'hung', 'ngoc@gmail.com'].map(account)
  accounts[0].conversations = [{ id: 'c1', updatedAt: '2026-12-02T10:00:00Z' }, { id: 'old', updatedAt: '2026-10-01T10:00:00Z' }]
  accounts[0].traces = [
    { conversationId: 'c1', tool: 'search_catalog', ms: 200 },
    { conversationId: 'c1', tool: 'search_catalog', ms: 400 },
    { conversationId: 'c1', tool: 'moderation', ms: 50, guardrail: true },
    { conversationId: 'old', tool: 'compose_card', ms: 900 },
  ]
  const o = summarize(accounts, now)

  it('counts demo and self-signed-up accounts, new and active ones', () => {
    expect(o.users).toMatchObject({ total: 4, demo: 3, selfSignedUp: 1, new7d: 1, active7d: 1 })
    expect(o.users.rows[0].userId).toBe('khoi') // most recently active first
    expect(o.users.rows.find((r) => r.userId === 'ngoc@gmail.com')).toMatchObject({ wallet: 5_000_000, orders: 0, demo: false })
  })

  it('adds up orders and funds across accounts, newest orders first', () => {
    const all = accounts.flatMap((a) => a.orders)
    expect(o.orders.total).toBe(all.length)
    expect(Object.values(o.orders.byStatus).reduce((s, n) => s + n, 0)).toBe(all.length)
    expect(o.orders.recent.length).toBe(Math.min(20, all.length))
    expect(o.orders.recent.map((r) => r.createdAt)).toEqual([...o.orders.recent.map((r) => r.createdAt)].sort().reverse())
    expect(o.funds.total).toBe(accounts.flatMap((a) => a.funds).length)
    expect(o.money.walletTotal).toBe(o.users.rows.reduce((s, r) => s + r.wallet, 0))
  })

  it('counts the last 7 days of agent tool use, without guardrail steps or older chats', () => {
    expect(o.agent).toMatchObject({ conversations7d: 1, chatUsers7d: 1, toolSteps: 2, guardrailSteps: 1, avgToolMs: 300 })
    expect(o.agent.topTools).toEqual([{ tool: 'search_catalog', count: 2 }])
  })

  it('runs the money check on every account (the seed adds up)', () => {
    expect(o.moneyCheck).toEqual({ accounts: 4, problems: [] })
  })

  it('lets only the admin group in', () => {
    expect(isAdmin({ groups: ['admin'] })).toBe(true)
    expect(isAdmin({ groups: [] })).toBe(false)
    expect(isAdmin({ groups: ['admins'] })).toBe(false)
  })
})
