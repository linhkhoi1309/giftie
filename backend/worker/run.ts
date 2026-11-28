import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { TABLE_NAME, doc, gsi, queryGsi1, strip } from '../shared/db'
import { MAX_ATTEMPTS, isDue, jobKey, type Job, type JobKind } from '../shared/jobs'
import { advanceOrders, nextDeliveryRun } from '../shared/orders'
import * as repo from '../shared/repo'

// Runs due Jobs (backend/shared/jobs.ts). Handlers must be idempotent: two overlapping runs, or a retry after a
// crash, may run the same job twice. advanceOrders is: it only moves an order from the status it read.

type Outcome = { done: true } | { runAt: string }

const handlers: Record<JobKind, (userId: string, job: Job, offset: number, now: Date) => Promise<Outcome>> = {
  async delivery_step(userId, job, offset, now) {
    const order = await repo.getOrder(userId, job.payload.orderId)
    if (!order) return { done: true }
    const [advanced] = await advanceOrders(userId, [order], offset, now)
    return nextDeliveryRun(advanced)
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
