import { describe, expect, it } from 'vitest'
import type { GroupFund, Order } from '../../src/shared/contracts'
import { birthdayOccasion, busyWith, kinshipFor } from './people'

describe('birthdayOccasion', () => {
  it('makes a yearly birthday with a 7-day reminder for a person with a birthday', () => {
    expect(birthdayOccasion({ id: 'r-hoa', name: 'Hoa', birthday: '2000-03-12' })).toMatchObject({
      recipientId: 'r-hoa',
      type: 'birthday',
      title: 'Sinh nhật Hoa',
      date: '2000-03-12',
      recurring: true,
      reminderDaysBefore: 7,
    })
  })

  it('makes none without a birthday', () => {
    expect(birthdayOccasion({ id: 'r-x', name: 'X' })).toBeUndefined()
  })
})

describe('kinshipFor', () => {
  it('takes the title from the name, else the usual term for the relationship', () => {
    expect(kinshipFor('chị Ngọc', 'colleague')).toBe('chị')
    expect(kinshipFor('Anh Tuấn', 'client')).toBe('anh')
    expect(kinshipFor('Hoa', 'friend')).toBe('bạn')
    expect(kinshipFor('Mẹ', 'mother')).toBe('mẹ')
    expect(kinshipFor('Linh', 'other')).toBe('bạn')
  })
})

describe('busyWith (deleting a person)', () => {
  const order = (status: Order['status'], recipientId = 'r-hoa') => ({ recipientId, status }) as Order
  const fund = (status: GroupFund['status'], recipientId = 'r-hoa') => ({ recipientId, status }) as GroupFund

  it('blocks while a gift for them waits for the PIN, is on its way, or a fund for them is still open', () => {
    expect(busyWith('r-hoa', [order('pending_approval')], [])).toBe('pending_order')
    expect(busyWith('r-hoa', [order('out_for_delivery')], [])).toBe('pending_order')
    expect(busyWith('r-hoa', [], [fund('collecting')])).toBe('open_fund')
    expect(busyWith('r-hoa', [], [fund('deadline_missed')])).toBe('open_fund')
  })

  it('allows it once everything for them is finished, and ignores other people', () => {
    expect(busyWith('r-hoa', [order('delivered'), order('cancelled'), order('pending_approval', 'r-me')], [fund('ordered'), fund('refunded')])).toBeUndefined()
  })
})
