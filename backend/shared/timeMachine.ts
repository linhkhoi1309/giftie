import type { Occasion, UserProfile } from '../../src/shared/contracts'
import { daysBetween, nextOccurrence } from '../../src/lib/dates'
import { userToday } from './clock'
import { putReminder, reminderNotification } from './reminders'
import * as repo from './repo'

// Demo time machine (PLAN.md §4.4, B4.3): shifts the user's "today" with timeOffsetDays. Every date the app and
// the agent see goes through that offset (shared/clock.ts), and the worker compares Job runAt with the shifted
// clock, so after a change one worker run for this user catches up reminders, deliveries and fund deadlines.

export type TimeAction = 'jump_next_occasion' | 'plus_day' | 'reset'

export const JUMP_DAYS_BEFORE = 7

// How many days to add for "jump to 7 days before the next occasion": the soonest occasion more than 7 days away
export function jumpTarget(occasions: Occasion[], today: string): { occasion: Occasion; date: string; days: number } | undefined {
  return occasions
    .map((occasion) => {
      const date = nextOccurrence(occasion.date, today, occasion.recurring)
      return { occasion, date, left: daysBetween(today, date) }
    })
    .filter((x) => x.left > JUMP_DAYS_BEFORE)
    .sort((a, b) => a.left - b.left)
    .map(({ occasion, date, left }) => ({ occasion, date, days: left - JUMP_DAYS_BEFORE }))[0]
}

export async function moveTime(
  userId: string,
  action: TimeAction,
  catchUp: (userId: string) => Promise<unknown>,
  now = new Date(),
): Promise<UserProfile> {
  const stored = await repo.getStoredProfile(userId)
  let offset = stored.timeOffsetDays
  let fired: { occasion: Occasion; date: string } | undefined
  if (action === 'reset') offset = 0
  else if (action === 'plus_day') offset += 1
  else {
    const occasions = await repo.listOccasions(userId)
    const target = jumpTarget(occasions, userToday(offset, now))
    if (target) {
      offset += target.days
      fired = target
    }
  }
  await repo.updateProfile(userId, { timeOffsetDays: offset })
  // The jump promises "7 days before": that occasion's reminder shows even if it's set to fewer days before
  if (fired) {
    const recipient = fired.occasion.recipientId ? await repo.getRecipient(userId, fired.occasion.recipientId) : undefined
    await putReminder(
      userId,
      reminderNotification(fired.occasion, recipient, fired.date, userToday(offset, now), now.toISOString()),
    )
  }
  await catchUp(userId)
  return repo.getProfile(userId)
}
