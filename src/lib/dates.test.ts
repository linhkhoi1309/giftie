import { describe, expect, it } from 'vitest'
import { addDays, dateInMonth, daysBetween, monthGrid, nextOccurrence } from './dates'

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

  it('places yearly and one-off dates in a month', () => {
    expect(dateInMonth('1968-12-01', true, 2026, 11)).toBe('2026-12-01')
    expect(dateInMonth('1968-12-01', true, 2026, 10)).toBeUndefined()
    expect(dateInMonth('2026-12-07', false, 2027, 11)).toBeUndefined()
    expect(dateInMonth('2000-02-29', true, 2027, 1)).toBe('2027-02-28')
  })

  it('builds a Monday-first month grid', () => {
    const nov = monthGrid(2026, 10) // 1/11/2026 is a Sunday
    expect(nov[0]).toBe('2026-10-26')
    expect(nov[6]).toBe('2026-11-01')
    expect(nov.length % 7).toBe(0)
    expect(nov.at(-1)! >= '2026-11-30').toBe(true)
  })
})
