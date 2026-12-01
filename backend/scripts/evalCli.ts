import { readFileSync, writeFileSync } from 'node:fs'
import type { Message } from '@aws-sdk/client-bedrock-runtime'
import type { AgentEvent } from '../../src/shared/contracts'
import { loadCatalog } from '../agent/catalog'
import { loadContext } from '../agent/context'
import { makeConverse } from '../agent/converse'
import { appendUserText, runTurn } from '../agent/loop'
import { nudgesFor, userTexts } from '../agent/nudges'
import { preflight } from '../agent/preflight'
import { systemPrompt } from '../agent/prompt'
import { dropRepeatedOptions, tools } from '../agent/tools'
import { newId } from '../shared/db'
import * as repo from '../shared/repo'
import { resetUser } from '../seed/seed'
import { fillPlaceholders, grade, type EvalCase, type EvalTurn, type Grade } from '../evals/grade'

// Runs evals/cases.json against the live table and Nova (PLAN.md §9, B3.1), from CloudShell:
//   bash infra/run-evals.sh                 # every case
//   bash infra/run-evals.sh full-solo-flow-to-approval scam-link
// Each case resets its persona first (the agent creates orders, cards and funds), runs its messages in one
// conversation through the same preflight + loop as the agent Lambda, and is graded by evals/grade.ts. The
// personas are reset again at the end. Exit code 1 if any case fails.

const file = process.env.EVAL_CASES ?? 'evals/cases.json'
const only = process.argv.slice(2)
const { cases } = JSON.parse(readFileSync(file, 'utf8')) as { cases: EvalCase[] }
const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases
const converse = makeConverse()

async function runCase(c: EvalCase): Promise<{ grade: Grade; turns: EvalTurn[] }> {
  await resetUser(c.persona)
  const catalog = await loadCatalog()
  const history: Message[] = []
  const turns: EvalTurn[] = []
  const started = Date.now()
  for (const raw of c.messages) {
    const profile = await repo.getProfile(c.persona)
    const message = fillPlaceholders(raw, turns.flatMap((t) => t.events), profile.language)
    if (message === undefined) {
      turns.push({ message: raw, events: [{ type: 'error', message: 'placeholder had nothing to fill', retryable: false, code: 'internal' }] })
      break
    }
    const events: AgentEvent[] = []
    const emit = (e: AgentEvent) => events.push(e)
    try {
      const context = await loadContext(c.persona, profile.today, c.context as Record<string, unknown> | undefined)
      const pre = await preflight(message, profile.language, emit)
      const recent = userTexts(history)
      appendUserText(history, pre.message)
      for (const note of pre.notes) appendUserText(history, note)
      if (!pre.blockedReply)
        await runTurn({
          converse,
          tools,
          system: systemPrompt(profile, context, tools.map((t) => t.name)),
          messages: history,
          ctx: { userId: c.persona, profile, lang: profile.language, conversationId: newId('eval'), userMessage: pre.message },
          emit,
          nudge: nudgesFor(pre.message, recent),
          filterText: dropRepeatedOptions,
          deadline: Date.now() + 60_000,
        })
      else emit({ type: 'message', text: pre.blockedReply })
    } catch (err) {
      emit({ type: 'error', message: (err as Error).message, retryable: false, code: 'internal' })
    }
    turns.push({ message, events })
  }
  return { grade: { ...grade(c, turns, catalog), ms: Date.now() - started }, turns }
}

const results: { grade: Grade; turns: EvalTurn[] }[] = []
for (const c of selected) {
  const r = await runCase(c)
  results.push(r)
  const g = r.grade
  console.log(`${g.pass ? '✓' : '✗'} ${g.id.padEnd(32)} ${String(Math.round((g.ms ?? 0) / 100) / 10).padStart(5)} s  ${g.tools.join(' → ')}`)
  for (const f of g.failures) console.log(`    ✗ ${f}`)
  if (!g.pass)
    for (const t of r.turns) {
      console.log(`    > ${t.message}`)
      for (const e of t.events) if (e.type === 'message') console.log(`    < ${e.text.replace(/\n/g, ' ')}`)
    }
}
for (const p of new Set(selected.map((c) => c.persona))) await resetUser(p)

const passed = results.filter((r) => r.grade.pass).length
console.log(`\n${passed}/${results.length} cases passed`)
const out = `/tmp/giftie-evals-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`
writeFileSync(out, JSON.stringify(results, null, 1))
console.log(`full transcripts: ${out}`)
process.exit(passed === results.length ? 0 : 1)
