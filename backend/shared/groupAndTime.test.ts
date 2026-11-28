import { describe, expect, it } from 'vitest'
import type { Occasion, OrderItem } from '../../src/shared/contracts'
import { catalog, voucherDefs } from '../seed/catalog'
import { SEEDED_USERS, buildPersona } from '../seed/personas'
import { personaJobs } from '../seed/seed'
import { userToday } from './clock'
import { deadlineAt, deadlineJob, downgradePick, refundShares, takesOrganizerName } from './funds'
import { budgetInsight, estimateFor } from './insights'
import { isDue } from './jobs'
import { cartFromCatalog, quoteOrder } from './orders'
import { nextReminder, reminderJob, reminderNotification } from './reminders'
import { deriveProfile } from './repo'
import { jumpTarget } from './timeMachine'

const NOW = new Date('2026-11-28T03:00:00Z') // 10:00 in Vietnam
const TODAY = '2026-11-28'

describe('group funds: refunds and downgrades (B3.5, B3.6)', () => {
  it('splits a surplus by what each person paid, in thousands, adding up exactly', () => {
    const paid = [
      { id: 'a', amount: 200_000 },
      { id: 'b', amount: 200_000 },
      { id: 'c', amount: 400_000 },
    ]
    const shares = refundShares(paid, 101_000)
    expect([...shares.values()].reduce((s, x) => s + x, 0)).toBe(101_000)
    expect(shares.get('c')).toBe(50_000)
    expect(shares.get('b')).toBe(25_000)
    expect(shares.get('a')).toBe(26_000) // the rounding remainder goes to the first payer
    expect(refundShares(paid, 0).size).toBe(0)
    expect(refundShares([], 50_000).size).toBe(0)
  })

  it('stops a new payment from taking the organizer’s name, whose refunds go to their wallet', () => {
    const fund = { organizerName: 'Lan' }
    expect(takesOrganizerName('lan ', fund)).toBe(true)
    expect(takesOrganizerName('LAN', fund)).toBe(true)
    expect(takesOrganizerName('Lan Anh', fund)).toBe(false)
  })

  it('picks the cheapest plan item whose full price fits what was collected', () => {
    const vouchers = voucherDefs.map(({ expiresInDays: _d, ...v }) => ({ ...v, id: `v-${v.code}`, expiresAt: '2026-12-31T00:00:00Z' }))
    const price = (items: OrderItem[]) => {
      const cart = cartFromCatalog(items, catalog, true)
      return 'unknown' in cart ? undefined : quoteOrder(cart, vouchers, undefined, NOW)
    }
    const plan: OrderItem[] = [
      { productId: 'p-candles', name: 'Nến', price: 850_000, quantity: 1 },
      { productId: 'p-travel-tea', name: 'Trà', price: 450_000, quantity: 1 },
    ]
    expect(downgradePick(plan, 500_000, price)?.item.productId).toBe('p-travel-tea')
    expect(downgradePick(plan, 100_000, price)).toBeUndefined()
  })

  it('arms the deadline job at the fund deadline, 17:00 Vietnam time', () => {
    expect(deadlineAt('2026-12-01')).toBe('2026-12-01T10:00:00.000Z')
    const job = deadlineJob({ id: 'fund-x', deadline: deadlineAt('2026-12-01') }, 'T')
    expect(job).toMatchObject({ id: 'j-fund-fund-x', kind: 'fund_deadline', payload: { fundId: 'fund-x' } })
    expect(isDue(job, NOW, 3)).toBe(false) // 1/12 10:00 on the shifted clock: not yet
    expect(isDue(job, NOW, 4)).toBe(true) // 4 days ahead in the time machine: past the deadline
    expect(isDue(job, NOW, 0)).toBe(false)
  })
})

describe('reminders (B4.1, B4.2)', () => {
  const o = (over: Partial<Occasion>): Occasion => ({
    id: 'o-1',
    type: 'birthday',
    title: 'Sinh nhật Mẹ',
    date: '1968-12-10',
    recurring: true,
    reminderDaysBefore: 7,
    ...over,
  })

  it('is due at 00:00 Vietnam time on the reminder day', () => {
    expect(nextReminder(o({}), TODAY)).toEqual({ date: '2026-12-10', runAt: '2026-12-02T17:00:00.000Z' })
  })

  it('moves a yearly occasion whose reminder day passed to next year, and drops a late one-off', () => {
    expect(nextReminder(o({ date: '1968-12-01' }), TODAY)?.date).toBe('2027-12-01')
    expect(nextReminder(o({ date: '2026-12-01', recurring: false }), TODAY)).toBeUndefined()
    expect(nextReminder(o({ date: '2026-11-01', recurring: false }), TODAY)).toBeUndefined()
    expect(reminderJob(o({}), TODAY, 'T')).toMatchObject({ id: 'j-rem-o-1', kind: 'reminder', payload: { occasionId: 'o-1' } })
  })

  it('writes one inbox item per occurrence that opens the agent with the person and the occasion', () => {
    const n = reminderNotification(
      o({}),
      { id: 'r-me', name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ', interests: ['trà sen', 'hoa lan'], memories: [] },
      '2026-12-10',
      '2026-12-03',
      'T',
    )
    expect(n).toMatchObject({ id: 'n-rem-o-1-2026-12-10', type: 'reminder', title: 'Sinh nhật Mẹ còn 7 ngày' })
    expect(n.body).toContain('trà sen, hoa lan')
    expect(n.link).toMatch(/^\/agent\?recipientId=r-me&occasionId=o-1&label=/)
  })
})

describe('seeded jobs and the time machine', () => {
  const personas = SEEDED_USERS.map((u) => buildPersona(u, TODAY, NOW))

  it('arms no reminder that would fire right after a reset (the seed already has today’s inbox items)', () => {
    for (const p of personas) {
      const due = personaJobs(p, TODAY, NOW.toISOString()).filter(
        (j) => j.model === 'JOB' && (j as unknown as { kind: string }).kind === 'reminder' && isDue(j as never, NOW, 0),
      )
      expect(due).toEqual([])
    }
  })

  it('arms Lan’s two fund deadlines and every booked parcel', () => {
    const lan = personas.find((p) => p.profile.id === 'lan')!
    const ids = personaJobs(lan, TODAY, NOW.toISOString()).map((j) => (j as unknown as { id: string }).id)
    expect(ids).toEqual(expect.arrayContaining(['j-fund-fund-minh', 'j-fund-fund-thao']))
    for (const p of personas)
      for (const o of p.orders.filter((x) => x.status === 'scheduled'))
        expect(personaJobs(p, TODAY, 'T').some((j) => (j as unknown as { id: string }).id === `j-deliv-${o.id}`)).toBe(true)
  })

  it('jumps to 7 days before the soonest occasion that is more than 7 days away', () => {
    const khoi = personas.find((p) => p.profile.id === 'khoi')!
    const t = jumpTarget(khoi.occasions, TODAY)!
    expect(t.days).toBeGreaterThan(0)
    expect(t.date > TODAY).toBe(true)
    const nearer = khoi.occasions.filter((o) => {
      const left = jumpTarget([o], TODAY)
      return left && left.days < t.days
    })
    expect(nearer).toEqual([])
  })
})

describe('budget insight (B4.4)', () => {
  it('projects Hùng over his gift budget, with the heaviest occasion named', () => {
    const now = NOW
    const hung = buildPersona('hung', userToday(0, now), now)
    const ledger = hung.ledger.map((l) => ({ ...l, balanceAfter: 0 }))
    const profile = deriveProfile(hung.profile, ledger, now)
    const insight = budgetInsight(profile, hung.occasions, hung.recipients, hung.orders)
    expect(insight.windowDays).toBe(30)
    expect(insight.occasions.length).toBeGreaterThanOrEqual(3)
    expect(insight.spent + insight.projected).toBeGreaterThan(insight.budget)
    expect(insight.heaviest?.estimate).toBe(Math.max(...insight.occasions.map((o) => o.estimate)))
  })

  it('estimates from the occasion, then past gifts to the person, then the relationship', () => {
    const r = { id: 'r1', name: 'A', relationship: 'friend', kinshipTerm: 'bạn', interests: [], memories: [] }
    const occ = { id: 'o', type: 'birthday' as const, title: 't', date: '2000-01-01', recurring: true, reminderDaysBefore: 7, recipientId: 'r1' }
    expect(estimateFor({ ...occ, typicalSpend: 777_000 }, r, [r], [])).toBe(777_000)
    expect(estimateFor(occ, r, [r], [])).toBe(300_000)
    const past = { id: 'x', type: 'gift' as const, recipientId: 'r1', items: [], voucherIds: [], subtotal: 0, discount: 0, shipping: 0, total: 520_000, status: 'delivered' as const, statusHistory: [], createdAt: '2025-01-01T00:00:00Z' }
    expect(estimateFor(occ, r, [r], [past])).toBe(520_000)
  })
})
