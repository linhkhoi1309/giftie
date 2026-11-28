import { describe, expect, it } from 'vitest'
import type { LedgerEntry } from '../../src/shared/contracts'
import { todayVn, userToday } from './clock'
import { defaultProfile, deriveProfile, monthSpent } from './repo'

const entry = (kind: LedgerEntry['kind'], amount: number, createdAt: string): LedgerEntry => ({
  id: createdAt,
  kind,
  amount,
  balanceAfter: 0,
  createdAt,
})

describe('clock', () => {
  it('uses Vietnam time, not the Lambda UTC clock', () => {
    // 18:30 UTC on 30/11 is already 01:30 on 1/12 in Vietnam
    expect(todayVn(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12-01')
    expect(userToday(3, new Date('2026-11-28T03:00:00Z'))).toBe('2026-12-01')
  })
})

describe('monthSpent', () => {
  const ledger = [
    entry('gift_payment', -500_000, '2026-11-05T03:00:00Z'),
    entry('contribution', -200_000, '2026-11-20T03:00:00Z'),
    entry('refund', 50_000, '2026-11-21T03:00:00Z'),
    entry('topup', 1_000_000, '2026-11-22T03:00:00Z'), // money in, not spend
    entry('gift_payment', -300_000, '2026-10-30T03:00:00Z'), // last month
  ]

  it('counts payments out minus refunds in the current month', () => {
    expect(monthSpent(ledger, '2026-11-28', 0)).toBe(650_000)
  })

  it('follows the time machine into the next month', () => {
    // Jumped 10 days ahead: today is 8/12; nothing in the ledger lands in December yet
    expect(monthSpent(ledger, '2026-12-08', 10)).toBe(0)
  })
})

describe('deriveProfile', () => {
  it('adds the shifted today and month spend to the stored profile', () => {
    const p = deriveProfile({ ...defaultProfile('hung'), timeOffsetDays: 2 }, [], new Date('2026-11-28T03:00:00Z'))
    expect(p.today).toBe('2026-11-30')
    expect(p.monthSpent).toBe(0)
    expect(p.persona).toBe('budget')
    expect(p.name).toBe('Hùng')
  })
})
