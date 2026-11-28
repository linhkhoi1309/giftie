import type { Notification, Occasion, Recipient } from '../../src/shared/contracts'
import { addDays, daysBetween, nextOccurrence } from '../../src/lib/dates'
import { planGiftLink } from '../../src/lib/links'
import { userToday } from './clock'
import { ConditionFailed, TABLE_NAME, item, pk, sk, transact } from './db'
import { jobPut, type Job } from './jobs'
import * as repo from './repo'

// Occasion reminders (PLAN.md §4.4, B4.1/B4.2). Each occasion has one reminder Job (fixed id per occasion), due at
// 00:00 Vietnam time on the reminder day of the user's shifted clock, so a time-machine jump to that day makes it
// due at once. Running it writes an inbox item with a fixed id per occurrence (so a re-run can't duplicate it) and
// re-arms the job for next year when the occasion recurs.

export const reminderJobId = (occasionId: string) => `j-rem-${occasionId}`

// The next occurrence whose reminder day is today or later. A one-off occasion whose reminder day already passed
// gets no reminder (the user added it late); a yearly one moves to next year.
export function nextReminder(o: Occasion, today: string): { date: string; runAt: string } | undefined {
  let date = nextOccurrence(o.date, today, o.recurring)
  if (date < today) return undefined
  let day = addDays(date, -o.reminderDaysBefore)
  if (day < today) {
    if (!o.recurring) return undefined
    date = nextOccurrence(o.date, addDays(date, 1), true)
    day = addDays(date, -o.reminderDaysBefore)
  }
  return { date, runAt: new Date(`${day}T00:00:00+07:00`).toISOString() }
}

export function reminderJob(o: Occasion, today: string, at: string): Job | undefined {
  const next = nextReminder(o, today)
  if (!next) return undefined
  return {
    id: reminderJobId(o.id),
    kind: 'reminder',
    runAt: next.runAt,
    payload: { occasionId: o.id },
    status: 'pending',
    attempts: 0,
    createdAt: at,
  }
}

// The inbox item: "Sinh nhật Mẹ còn 7 ngày", what Giftie remembers, and a deep link that opens the Agent with the
// person and the occasion as context (same format as the app's "Plan gift" buttons)
export function reminderNotification(o: Occasion, recipient: Recipient | undefined, date: string, today: string, at: string): Notification {
  const left = daysBetween(today, date)
  const when = left <= 0 ? 'hôm nay' : left === 1 ? 'ngày mai' : `còn ${left} ngày`
  const likes = recipient?.interests.slice(0, 2).join(', ')
  return {
    id: `n-rem-${o.id}-${date}`,
    type: 'reminder',
    title: `${o.title} ${when}`,
    body: recipient
      ? `${likes ? `Giftie nhớ ${recipient.kinshipTerm} thích ${likes}. ` : ''}Lên kế hoạch quà nhé?`
      : 'Lên kế hoạch quà nhé?',
    link: recipient
      ? planGiftLink(recipient, { id: o.id, title: o.title }, `Giúp mình lên kế hoạch quà ${o.title.toLowerCase()}`)
      : '/calendar',
    read: false,
    createdAt: at,
  }
}

// Writes the reminder once per occurrence; false if it was already there
export async function putReminder(owner: string, n: Notification): Promise<boolean> {
  try {
    await transact([
      {
        Put: {
          TableName: TABLE_NAME,
          Item: item({ pk: pk.user(owner), sk: sk('NOTIF', n.id) }, 'NOTIF', n, owner),
          ConditionExpression: 'attribute_not_exists(pk)',
        },
      },
    ])
    return true
  } catch (err) {
    if (err instanceof ConditionFailed) return false
    throw err
  }
}

// An occasion and its reminder Job, written together (POST /occasions and the agent's create_occasion)
export async function createOccasion(userId: string, occasion: Occasion, now = new Date()): Promise<Occasion> {
  const { timeOffsetDays } = await repo.getStoredProfile(userId)
  const job = reminderJob(occasion, userToday(timeOffsetDays, now), now.toISOString())
  await repo.putOccasion(userId, occasion)
  if (job) await transact([jobPut(userId, job)])
  return occasion
}
