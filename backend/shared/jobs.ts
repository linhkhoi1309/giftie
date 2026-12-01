import { TABLE_NAME, gsi, item, pk, sk, type TransactItem } from './db'

// Jobs (PLAN.md §4.4, B2.7): work that must happen later even if nobody opens the app. A Job lives in its owner's
// partition (so "Reset demo data" removes it) and, while pending, in GSI1 under JOB#pending sorted by runAt. The
// `worker` Lambda (backend/worker) runs every minute from an EventBridge rule and runs the due ones.
//
// runAt is on the **user's shifted clock** (PLAN.md §4.4): a job is due when runAt <= now + timeOffsetDays. Offsets
// differ per user, so the worker reads every pending job (a demo has a handful) and checks each against its owner's
// offset; after a time-machine jump, one worker run for that user catches up.

// delivery_step: move a booked parcel along (B2.7). fund_deadline: a group fund's deadline passes (B3.6).
// reminder: an occasion is N days away (B4.1/B4.2). The nightly demo reset isn't a Job: it runs on real time,
// not a user's shifted clock (backend/worker/run.ts).
export type JobKind = 'delivery_step' | 'fund_deadline' | 'reminder' | 'accept_deadline'
export type JobStatus = 'pending' | 'done' | 'failed'

export interface Job {
  id: string
  kind: JobKind
  runAt: string // ISO instant on the owner's shifted clock
  payload: { orderId?: string; fundId?: string; occasionId?: string }
  status: JobStatus
  attempts: number
  lastError?: string
  createdAt: string
}

export const MAX_ATTEMPTS = 3
const DAY_MS = 86_400_000

export const jobKey = (userId: string, id: string) => ({ pk: pk.user(userId), sk: sk('JOB', id) })

// The write for a new pending job, for use inside a transaction (e.g. with the payment that books a parcel)
export function jobPut(userId: string, job: Job): TransactItem {
  const key = { ...jobKey(userId, job.id), gsi1pk: gsi.pendingJobs, gsi1sk: job.runAt }
  return { Put: { TableName: TABLE_NAME, Item: item(key, 'JOB', job, userId) } }
}

export function isDue(job: Pick<Job, 'runAt'>, now: Date, timeOffsetDays: number): boolean {
  return job.runAt <= new Date(now.getTime() + timeOffsetDays * DAY_MS).toISOString()
}
