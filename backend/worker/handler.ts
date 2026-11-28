import demo from '../../src/shared/demo-accounts.json'
import { todayVn } from '../shared/clock'
import { ConditionFailed, TABLE_NAME, doc, item, sk } from '../shared/db'
import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { resetUser } from '../seed/seed'
import { runDueJobs } from './run'

// The `worker` Lambda (PLAN.md §2, B2.7). Invoked every minute by the EventBridge rule giftie-worker-every-minute
// (infra/setup.sh), and directly with { userId } to catch one user up, e.g. after a time-machine jump. It has no
// Function URL: nothing outside AWS can call it.

// Nightly demo reset (PLAN.md §10, B4.3): in the 03:00 hour, Vietnam time, every demo account goes back to its
// seeded state, once per day. Real time on purpose: a judge who jumped a week ahead with the time machine must not
// lose their demo mid-session. A conditional marker item makes overlapping runs reset only once.
export async function nightlyReset(now = new Date()): Promise<string[]> {
  if (process.env.NIGHTLY_RESET === 'off') return []
  const hourVn = (now.getUTCHours() + 7) % 24
  if (hourVn !== 3) return []
  try {
    await doc.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: item({ pk: 'SYSTEM', sk: sk('MARKER', `nightly-${todayVn(now)}`) }, 'MARKER', { at: now.toISOString() }),
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    )
  } catch (err) {
    if ((err as Error).name === 'ConditionalCheckFailedException' || err instanceof ConditionFailed) return []
    throw err
  }
  const users = demo.accounts.map((a) => a.username)
  for (const u of users) await resetUser(u, now)
  return users
}

export async function handler(event: { userId?: string } = {}) {
  const started = Date.now()
  const userId = typeof event.userId === 'string' ? event.userId : undefined
  const reset = userId ? [] : await nightlyReset()
  const summary = await runDueJobs(new Date(), userId)
  // One line per run that did something, so CloudWatch stays readable at one run a minute
  if (summary.ran || summary.failed || reset.length)
    console.log(JSON.stringify({ msg: 'worker run', ...summary, reset, ms: Date.now() - started }))
  return { ...summary, reset }
}
