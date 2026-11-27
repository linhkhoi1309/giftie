import { describe, expect, it } from 'vitest'
import type { Contribution } from '../shared/contracts'
import { buildGroupCard } from './groupCard'

const c = (name: string, status: Contribution['status'], wish?: string): Contribution => ({
  id: name,
  fundId: 'f',
  name,
  amount: 200_000,
  status,
  simulated: true,
  wish,
})

describe('buildGroupCard', () => {
  it('puts each paid wish on its own line, signed by everyone who paid', () => {
    const card = buildGroupCard(
      { title: 'Sinh nhật anh Minh 🎂' },
      [c('Lan', 'paid', 'Chúc anh luôn giữ lửa!'), c('Mai', 'paid'), c('Hiếu', 'unpaid', 'chưa góp')],
      'fallback',
    )
    expect(card.message).toBe('“Chúc anh luôn giữ lửa!” — Lan')
    expect(card.fromNames).toEqual(['Lan', 'Mai'])
    expect(card.wishCount).toBe(1)
    expect(card.templateId).toBe('birthday-pattern')
  })

  it('falls back to a team message and caps the signature list', () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => c(n, 'paid'))
    const card = buildGroupCard({ title: 'Mừng cưới Hải 💍' }, many, 'Cả team chúc mừng!')
    expect(card.message).toBe('Cả team chúc mừng!')
    expect(card.fromNames).toEqual(['A', 'B', 'C', 'D', 'E', 'F', '+2'])
    expect(card.templateId).toBe('wedding-pattern')
  })
})
