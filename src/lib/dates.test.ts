import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, nextOccurrence } from './dates'

describe('dates', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-11-28', 3)).toBe('2026-12-01')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('counts days between dates', () => {
    expect(daysBetween('2026-11-28', '2026-12-01')).toBe(3)
    expect(daysBetween('2026-11-28', '2026-11-28')).toBe(0)
  })

  it('finds the next yearly occurrence on or after today', () => {
    expect(nextOccurrence('1968-12-01', '2026-11-28', true)).toBe('2026-12-01')
    expect(nextOccurrence('1968-11-28', '2026-11-28', true)).toBe('2026-11-28')
    expect(nextOccurrence('1968-03-10', '2026-11-28', true)).toBe('2027-03-10')
    expect(nextOccurrence('2000-02-29', '2027-01-01', true)).toBe('2027-02-28')
  })

  it('keeps one-off dates as they are', () => {
    expect(nextOccurrence('2026-12-20', '2026-11-28', false)).toBe('2026-12-20')
  })
})
