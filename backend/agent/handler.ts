import type { Message } from '@aws-sdk/client-bedrock-runtime'
import type { LambdaFunctionURLEvent } from 'aws-lambda'
import { daysBetween, nextOccurrence } from '../../src/lib/dates'
import type { AgentEvent, ChatMessage, Conversation, Occasion, UiBlock } from '../../src/shared/contracts'
import { Unauthorized, requireUser } from '../shared/auth'
import { batchWrite, getItem, item, newId, pk, putItem, sk } from '../shared/db'
import { HttpError, parseBody } from '../shared/http'
import * as repo from '../shared/repo'
import * as v from '../shared/validate'
import { currentModelId, makeConverse } from './converse'
import { countTurn, lockConversation, retentionTtl, unlockConversation } from './guards'
import { appendUserText, runTurn, trimHistory } from './loop'
import { nudgesFor } from './nudges'
import { preflight } from './preflight'
import { PROMPT_VERSION, systemPrompt, type ChatContext } from './prompt'
import { dropRepeatedOptions, tools } from './tools'

// The agent Lambda (PLAN.md §4.1): a streaming Function URL that answers one chat turn as newline-delimited
// AgentEvents (src/shared/contracts.ts). The Cognito token is checked in code, like the api Lambda.
// Per turn: rate limit and a per-conversation lock (guards.ts), preflight checks on the message (preflight.ts),
// the tool loop with a time budget (loop.ts), then the chat, the model history and the traces are saved with a
// 30-day TTL, and one log line records tokens, latency and the prompt version (B4.11e).

const converse = makeConverse()
const MAX_CHAT_MESSAGES = 60
const TURN_BUDGET_MS = 60_000 // no new model call after this; the Lambda's own timeout is 90 s

// A turn the input guardrail stopped: the reply goes into the history too, so it keeps alternating
function blockedTurn(text: string, history: Message[], emit: (e: AgentEvent) => void) {
  emit({ type: 'message', text })
  history.push({ role: 'assistant', content: [{ text }] })
  return { text, blocks: [] as UiBlock[], traces: [] }
}

interface ConversationLog {
  messages: Message[] // Bedrock history (trimmed), kept apart from the UI messages
  traceCount: number
}

async function loadContext(
  userId: string,
  today: string,
  c: Record<string, unknown> | undefined,
): Promise<ChatContext> {
  if (!c) return {}
  const recipientId = v.optStr(c.recipientId, 'context.recipientId', 60)
  const occasionId = v.optStr(c.occasionId, 'context.occasionId', 60)
  const fundId = v.optStr(c.fundId, 'context.fundId', 60)
  const [occasion, fund] = await Promise.all([
    occasionId ? getItem<Occasion>(repo.occasionKey(userId, occasionId)) : undefined,
    fundId ? repo.getFund(userId, fundId) : undefined,
  ])
  const rid = recipientId ?? occasion?.recipientId ?? fund?.recipientId
  const recipient = rid ? await repo.getRecipient(userId, rid) : undefined
  const nextDate = occasion && nextOccurrence(occasion.date, today, occasion.recurring)
  return {
    recipient,
    occasion: occasion && { ...occasion, nextDate, daysLeft: daysBetween(today, nextDate!) },
    fund,
  }
}

export const handler = awslambda.streamifyResponse(async (event: LambdaFunctionURLEvent, responseStream) => {
  const reply = (statusCode: number, body: unknown) => {
    const out = awslambda.HttpResponseStream.from(responseStream, {
      statusCode,
      headers: { 'content-type': 'application/json' },
    })
    out.write(JSON.stringify(body))
    out.end()
  }

  if (event.requestContext.http.method !== 'POST')
    return reply(405, { error: 'method_not_allowed', message: 'POST only' })

  let user
  try {
    user = await requireUser(event)
  } catch (err) {
    if (err instanceof Unauthorized) return reply(401, { error: 'unauthorized', message: err.message })
    throw err
  }

  let rawMessage: string, conversationId: string | undefined, rawContext: Record<string, unknown> | undefined
  try {
    const b = v.obj(parseBody(event))
    rawMessage = v.str(b.message, 'message', 2000)
    conversationId = v.optStr(b.conversationId, 'conversationId', 60)
    rawContext = b.context === undefined ? undefined : v.obj(b.context)
  } catch (err) {
    if (err instanceof HttpError) return reply(err.status, { error: err.code, message: err.message })
    throw err
  }

  const out = awslambda.HttpResponseStream.from(responseStream, {
    statusCode: 200,
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' },
  })
  const emit = (e: AgentEvent) => out.write(`${JSON.stringify(e)}\n`)

  const userId = user.userId
  const id = conversationId ?? newId('conv')
  const turnId = newId('turn')
  const started = Date.now()
  let locked = false

  try {
    // Guards first: they answer inside the stream, as the chat already shows these error codes
    const rate = await countTurn(userId)
    if (!rate.allowed) {
      emit({ type: 'error', message: '', retryable: false, code: 'rate_limited' })
      return
    }
    locked = await lockConversation(userId, id, turnId)
    if (!locked) {
      emit({ type: 'error', message: '', retryable: true, code: 'throttled' }) // a turn is still running here
      return
    }

    const logKey = { pk: pk.user(userId), sk: sk('CONVLOG', id) }
    const [profile, conversation, log] = await Promise.all([
      repo.getProfile(userId),
      conversationId ? repo.getConversation(userId, id) : undefined,
      conversationId ? getItem<ConversationLog>(logKey) : undefined,
    ])
    const context = await loadContext(userId, profile.today, rawContext)

    // Secrets masked, input guardrail, pasted-link check: before the model sees anything (preflight.ts)
    const pre = await preflight(rawMessage, profile.language, emit)
    const message = pre.message
    const history = log?.messages ?? []
    appendUserText(history, message)
    for (const note of pre.notes) appendUserText(history, note)
    const startedAt = new Date().toISOString()
    const result = pre.blockedReply
      ? blockedTurn(pre.blockedReply, history, emit)
      : await runTurn({
          converse,
          tools,
          system: systemPrompt(
            profile,
            context,
            tools.map((t) => t.name),
          ),
          messages: history,
          ctx: { userId, profile, lang: profile.language, conversationId: id, userMessage: message },
          emit,
          nudge: nudgesFor(message),
          filterText: dropRepeatedOptions,
          deadline: started + TURN_BUDGET_MS,
        })

    // Save the turn: UI messages, the model history, and one AgentTrace per tool step (B1.8)
    const traces = [...pre.traces, ...result.traces]
    const blocks = [...pre.blocks, ...result.blocks]
    const now = new Date().toISOString()
    const ttl = retentionTtl()
    const chat: ChatMessage[] = [
      ...(conversation?.messages ?? []),
      { role: 'user' as const, text: message, createdAt: startedAt },
      { role: 'assistant' as const, text: result.text || undefined, blocks: blocks.length ? blocks : undefined, createdAt: now },
    ].slice(-MAX_CHAT_MESSAGES)
    const saved: Conversation = {
      id,
      title: conversation?.title ?? message.slice(0, 60),
      messages: chat,
      updatedAt: now,
    }
    const traceBase = log?.traceCount ?? 0
    await Promise.all([
      putItem({ pk: pk.user(userId), sk: sk('CONV', id) }, 'CONV', { ...saved, ttl }, userId),
      putItem(logKey, 'CONVLOG', { messages: trimHistory(history), traceCount: traceBase + traces.length, ttl }, userId),
      batchWrite(
        traces.map((t, i) => {
          const n = traceBase + i + 1
          return item(
            { pk: pk.user(userId), sk: sk('TRACE', `${id}#${String(n).padStart(4, '0')}`) },
            'TRACE',
            { ...t, step: n, id: `${id}-${n}`, conversationId: id, ttl },
            userId,
          )
        }),
      ),
    ])
    emit({ type: 'done', conversationId: id })

    const r = result as { modelCalls?: number; usage?: unknown; outOfTime?: boolean }
    console.log(
      JSON.stringify({
        msg: 'agent turn',
        turnId,
        userId,
        conversationId: id,
        ms: Date.now() - started,
        modelCalls: r.modelCalls ?? 0,
        usage: r.usage,
        outOfTime: r.outOfTime || undefined,
        tools: traces.map((t) => t.tool),
        model: currentModelId(),
        promptVersion: PROMPT_VERSION,
      }),
    )
  } catch (err) {
    const name = (err as Error).name
    const throttled = name === 'ThrottlingException' || name === 'ServiceQuotaExceededException'
    console.error(JSON.stringify({ msg: 'agent turn failed', turnId, userId, error: (err as Error).stack ?? String(err) }))
    emit({
      type: 'error',
      message: '',
      retryable: true,
      code: throttled
        ? 'throttled'
        : name.endsWith('Exception') && name !== 'ConditionalCheckFailedException'
          ? 'model_error'
          : 'internal',
    })
  } finally {
    if (locked) await unlockConversation(userId, id, turnId).catch(() => {})
    out.end()
  }
})
