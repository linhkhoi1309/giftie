import { describe, expect, it } from 'vitest'
import { LOCK_MINUTES, MAX_TRIES, afterWrongPin, hashPin, isDemoUser, pinMatches, validPin } from './pin'

describe('PIN attempt limit', () => {
  it('locks for a few minutes on the fifth wrong PIN in a row, then starts counting again', () => {
    const now = new Date('2026-11-28T03:00:00Z')
    for (let n = 1; n < MAX_TRIES; n++) expect(afterWrongPin(n, now)).toBeUndefined()
    expect(afterWrongPin(MAX_TRIES, now)).toEqual({ failures: 0, lockedUntil: '2026-11-28T03:05:00.000Z' })
    expect(LOCK_MINUTES).toBe(5)
  })
})

describe('own PIN', () => {
  it('stores only a salted hash that matches the PIN and nothing else', () => {
    const stored = hashPin('482913')
    expect(stored.hash).not.toContain('482913')
    expect(pinMatches('482913', stored)).toBe(true)
    expect(pinMatches('482914', stored)).toBe(false)
    expect(hashPin('482913').salt).not.toBe(stored.salt)
  })

  it('takes exactly 6 digits, and keeps the demo PIN for the seeded accounts only', () => {
    expect(validPin('123456')).toBe(true)
    expect(validPin('12345')).toBe(false)
    expect(validPin('12345a')).toBe(false)
    expect(validPin(123456)).toBe(false)
    expect(isDemoUser('khoi')).toBe(true)
    expect(isDemoUser('ngoc@gmail.com')).toBe(false)
  })
})
