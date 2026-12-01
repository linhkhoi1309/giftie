import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { addDays, daysBetween, nextOccurrence } from '../../src/lib/dates'
import type { Occasion } from '../../src/shared/contracts'
import { userToday } from '../shared/clock'
import { TABLE_NAME, doc, getItem, gsi, queryGsi1, strip } from '../shared/db'
import { MAX_ATTEMPTS, isDue, jobKey, type Job, type JobKind } from '../shared/jobs'
import { loadCatalog } from '../agent/catalog'
import { autoBuy, expireFund, isOpen } from '../shared/funds'
import { advanceOrders, nextDeliveryRun } from '../shared/orders'
import { refundOrder } from '../shared/partners'
import { nextReminder, putReminder, reminderNotification } from '../shared/reminders'
import * as repo from '../shared/repo'

// Runs due Jobs (backend/shared/jobs.ts). Handlers must be idempotent: two overlapping runs, or a retry after a
// crash, may run the same job twice. advanceOrders is: it only moves an order from the status it read.

type Outcome = { done: true } | { runAt: string }

const handlers: Record<JobKind, (userId: string, job: Job, offset: number, now: Date) => Promise<Outcome>> = {
  async delivery_step(userId, job, offset, now) {
    const order = job.payload.orderId ? await repo.getOrder(userId, job.payload.orderId) : undefined
    if (!order) return { done: true }
    const [advanced] = await advanceOrders(userId, [order], offset, now)
    return nextDeliveryRun(advanced)
  },

  // A paid parcel its shop didn't accept in time: refund it and say so (docs/PARTNERS.md §9.2)
  async accept_deadline(userId, job) {
    const order = job.payload.orderId ? await repo.getOrder(userId, job.payload.orderId) : undefined
    if (order?.status === 'paid' && order.autoFulfil === false)
      await refundOrder(userId, order.id, { reason: `${order.partnerName ?? 'Cửa hàng'} chưa xác nhận đơn kịp thời` })
    return { done: true }
  },

  // The fund's deadline passed while it was still collecting: ask the organizer what to do (B3.6). A deadline
  // that was extended since this run was planned just moves the job.
  async fund_deadline(userId, job, _offset, now) {
    const fund = job.payload.fundId ? await repo.getFund(userId, job.payload.fundId) : undefined
    // Reached 100% but the purchase failed when it happened: try it again now
    if (fund?.status === 'reached') {
      await autoBuy(userId, fund.id, await loadCatalog(), now)
      return { done: true }
    }
    if (!fund || !isOpen(fund)) return { done: true }
    if (fund.deadline > job.runAt) return { runAt: fund.deadline }
    await expireFund(userId, fund.id, now)
    return { done: true }
  },

  // An occasion is reminderDaysBefore days away: inbox item, then next year's run for a yearly occasion (B4.2).
  // Reads the occasion again, so an edited date or a deleted occasion is respected.
  async reminder(userId, job, offset, now) {
    const o = job.payload.occasionId ? await getItem<Occasion>(repo.occasionKey(userId, job.payload.occasionId)) : undefined
    if (!o) return { done: true }
    const today = userToday(offset, now)
    const date = nextOccurrence(o.date, today, o.recurring)
    const left = daysBetween(today, date)
    if (left >= 0 && left <= o.reminderDaysBefore) {
      const recipient = o.recipientId ? await repo.getRecipient(userId, o.recipientId) : undefined
      await putReminder(userId, reminderNotification(o, recipient, date, today, now.toISOString()))
    }
    const next = nextReminder(o, addDays(date, 1))
    return next && next.runAt > job.runAt ? { runAt: next.runAt } : { done: true }
  },
}

// Records the outcome. Leaving GSI1 (REMOVE gsi1pk) is what takes a job off the pending list. Conditioned on the
// job still being pending, so an overlapping run that finished it first wins quietly.
async function finish(userId: string, job: Job, outcome: Outcome | { error: string }) {
  let update: string
  let values: Record<string, unknown>
  if ('runAt' in outcome) {
    update = 'SET runAt = :runAt, gsi1sk = :runAt, attempts = :zero REMOVE lastError'
    values = { ':runAt': outcome.runAt, ':zero': 0 }
  } else if ('done' in outcome) {
    update = 'SET #s = :done REMOVE gsi1pk, gsi1sk, lastError'
    values = { ':done': 'done' }
  } else {
    const attempts = job.attempts + 1
    const failed = attempts >= MAX_ATTEMPTS
    update = `SET attempts = :attempts, lastError = :error${failed ? ', #s = :failed REMOVE gsi1pk, gsi1sk' : ''}`
    values = { ':attempts': attempts, ':error': outcome.error.slice(0, 500), ...(failed ? { ':failed': 'failed' } : {}) }
  }
  try {
    await doc.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: jobKey(userId, job.id),
        UpdateExpression: update,
        ConditionExpression: '#s = :pending',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ...values, ':pending': 'pending' },
      }),
    )
  } catch (err) {
    if ((err as Error).name !== 'ConditionalCheckFailedException') throw err
  }
}

export interface RunSummary {
  pending: number
  ran: number
  failed: number
}

// Runs every due job, or only one user's (after a time-machine jump). One user's jobs run one after another;
// users run in parallel.
export async function runDueJobs(now = new Date(), onlyUser?: string): Promise<RunSummary> {
  const rows = await queryGsi1(gsi.pendingJobs)
  const byUser = new Map<string, Job[]>()
  for (const row of rows) {
    const owner = row.owner as string
    if (onlyUser && owner !== onlyUser) continue
    byUser.set(owner, [...(byUser.get(owner) ?? []), strip<Job>(row)])
  }
  const summary: RunSummary = { pending: rows.length, ran: 0, failed: 0 }
  await Promise.all(
    [...byUser].map(async ([userId, jobs]) => {
      const { timeOffsetDays } = await repo.getStoredProfile(userId)
      for (const job of jobs.filter((j) => isDue(j, now, timeOffsetDays))) {
        try {
          await finish(userId, job, await handlers[job.kind](userId, job, timeOffsetDays, now))
          summary.ran++
        } catch (err) {
          summary.failed++
          console.error(JSON.stringify({ msg: 'job failed', userId, job: job.id, error: (err as Error).stack ?? String(err) }))
          await finish(userId, job, { error: (err as Error).message ?? String(err) }).catch(() => {})
        }
      }
    }),
  )
  return summary
}
