import { describe, expect, it } from 'vitest'
import { birthdayOccasion } from './people'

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
