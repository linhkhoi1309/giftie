import { describe, expect, it } from 'vitest'
import { deliveryDays, findSlot, slotFromText, slotsFor } from './slots'

const T = '2026-11-28'

describe('delivery slots', () => {
  it('offers the day before and the day of an occasion, 3 windows each', () => {
    const slots = slotsFor(T, '2026-12-01') // Mẹ's birthday, T+3
    expect(slots.map((s) => s.date)).toEqual([
      '2026-11-30',
      '2026-11-30',
      '2026-11-30',
      '2026-12-01',
      '2026-12-01',
      '2026-12-01',
    ])
    expect(slots[2]).toEqual({
      slotId: 'slot-2026-11-30-1800',
      date: '2026-11-30',
      from: '18:00',
      to: '20:00',
      fee: 15_000,
    })
  })

  it('never offers today, and falls back to the next two days', () => {
    expect(deliveryDays(T, '2026-11-29')).toEqual(['2026-11-29', '2026-11-30']) // occasion tomorrow
    expect(deliveryDays(T, T)).toEqual(['2026-11-29', '2026-11-30'])
    expect(deliveryDays(T)).toEqual(['2026-11-29', '2026-11-30'])
    expect(deliveryDays(T, '2027-06-01')).toEqual(['2026-11-29', '2026-11-30']) // too far out
  })

  it('re-derives a slot from its id and rejects made-up ones', () => {
    expect(findSlot('slot-2026-11-30-1400', T)).toMatchObject({ from: '14:00', to: '16:00', fee: 0 })
    expect(findSlot('slot-2026-11-30-1500', T)).toBeUndefined() // no such window
    expect(findSlot('slot-2026-11-28-0900', T)).toBeUndefined() // today
    expect(findSlot('slot-x', T)).toBeUndefined()
  })

  it('reads the SlotPicker message, across the new year too', () => {
    expect(slotFromText('Giao Thứ 2, 30/11, 09:00–11:00', T)?.slotId).toBe('slot-2026-11-30-0900')
    expect(slotFromText('Giao Thứ 7, 2/1, 18:00-20:00', '2026-12-30')?.slotId).toBe('slot-2027-01-02-1800')
    expect(slotFromText('giao lúc nào cũng được', T)).toBeUndefined()
  })
})
