import { describe, expect, it } from 'vitest'
import { birthdayOccasion, kinshipFor } from './people'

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
