import { describe, expect, it } from 'vitest'
import { LOCK_MINUTES, MAX_TRIES, afterWrongPin } from './pin'

describe('PIN attempt limit', () => {
  it('locks for a few minutes on the fifth wrong PIN in a row, then starts counting again', () => {
    const now = new Date('2026-11-28T03:00:00Z')
    for (let n = 1; n < MAX_TRIES; n++) expect(afterWrongPin(n, now)).toBeUndefined()
    expect(afterWrongPin(MAX_TRIES, now)).toEqual({ failures: 0, lockedUntil: '2026-11-28T03:05:00.000Z' })
    expect(LOCK_MINUTES).toBe(5)
  })
})
