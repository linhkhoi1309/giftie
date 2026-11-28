import { runDueJobs } from './run'

// The `worker` Lambda (PLAN.md §2, B2.7). Invoked every minute by the EventBridge rule giftie-worker-every-minute
// (infra/setup.sh), and directly with { userId } to catch one user up, e.g. after a time-machine jump. It has no
// Function URL: nothing outside AWS can call it.
export async function handler(event: { userId?: string } = {}) {
  const started = Date.now()
  const summary = await runDueJobs(new Date(), typeof event.userId === 'string' ? event.userId : undefined)
  // One line per run that did something, so CloudWatch stays readable at one run a minute
  if (summary.ran || summary.failed) console.log(JSON.stringify({ msg: 'worker run', ...summary, ms: Date.now() - started }))
  return summary
}
