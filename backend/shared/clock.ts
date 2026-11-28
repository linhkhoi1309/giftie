import { addDays } from '../../src/lib/dates'

// Lambdas run in UTC; the users (and the seed) live in Vietnam (UTC+7, no DST). Every "today" on the server goes
// through here, shifted by the user's time-machine offset (PLAN.md §4.4).

const VN_OFFSET_MS = 7 * 3_600_000

export function todayVn(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

export function userToday(timeOffsetDays: number, now = new Date()): string {
  return addDays(todayVn(now), timeOffsetDays)
}

// "2026-11" for the month containing `today`
export const monthOf = (isoDate: string) => isoDate.slice(0, 7)

// An instant shifted into the user's clock, as a Vietnam-local ISO date ("2026-11-28")
export function shiftedDate(isoInstant: string, timeOffsetDays: number): string {
  return userToday(timeOffsetDays, new Date(isoInstant))
}
