import { BedrockRuntimeClient, ConverseCommand, type Message } from '@aws-sdk/client-bedrock-runtime'
import type { LambdaFunctionURLEvent } from 'aws-lambda'
import { daysBetween, nextOccurrence } from '../../src/lib/dates'
import type { AgentEvent, ChatMessage, Conversation, Occasion, UiBlock } from '../../src/shared/contracts'
import { Unauthorized, requireUser } from '../shared/auth'
import { batchWrite, getItem, item, newId, pk, putItem, sk } from '../shared/db'
import { HttpError, parseBody } from '../shared/http'
import { AGENT_FALLBACK_MODEL_ID, AGENT_MODEL_ID, BEDROCK_REGION } from '../shared/models'
import * as repo from '../shared/repo'
import * as v from '../shared/validate'
import { appendUserText, runTurn, trimHistory, type Converse } from './loop'
import { systemPrompt, type ChatContext } from './prompt'
import { preflight } from './preflight'
import { SLOT_PICK, dropRepeatedOptions, tools } from './tools'

// The agent Lambda (PLAN.md §4.1): a streaming Function URL that answers one chat turn as newline-delimited
// AgentEvents (src/shared/contracts.ts). The Cognito token is checked in code, like the api Lambda.

const bedrock = new BedrockRuntimeClient({ region: BEDROCK_REGION })

// Nova 2 Lite through the global profile; if that route is refused (global.* can land in an SCP-denied region,
// PLAN.md §2.1), retry the call once on the regional fallback model.
let modelId = AGENT_MODEL_ID
const converse: Converse = async ({ system, messages, toolConfig }) => {
  const send = (id: string) =>
    bedrock.send(
      new ConverseCommand({
        modelId: id,
        system: [{ text: system }],
        messages,
        toolConfig,
        inferenceConfig: { maxTokens: 1500, temperature: 0.3 },
      }),
    )
  let out
  try {
    out = await send(modelId)
  } catch (err) {
    const name = (err as Error).name
    if (
      modelId === AGENT_FALLBACK_MODEL_ID ||
      !['AccessDeniedException', 'ValidationException', 'ResourceNotFoundException'].includes(name)
    )
      throw err
    console.warn(JSON.stringify({ msg: 'agent model refused, using fallback', modelId, error: name }))
    modelId = AGENT_FALLBACK_MODEL_ID
    out = await send(modelId)
  }
  return { message: out.output?.message ?? { role: 'assistant', content: [] }, stopReason: out.stopReason }
}

const MAX_CHAT_MESSAGES = 60

// Live test (28/11): after search_catalog, Nova sometimes describes products and prices in text instead of
// calling present_options. Its reply is held back and it gets one reminder.
// Live tests (28/11): Nova sometimes describes products and prices in text instead of calling present_options,
// or prices a physical gift without the slot picker. Its reply is held back and it gets one reminder.
const showSearchedGifts = ({ toolsUsed, blocks }: { toolsUsed: string[]; blocks: UiBlock[] }) => {
  const shown = (kind: string) => blocks.some((b) => b.kind === kind)
  if (toolsUsed.includes('search_catalog') && !shown('gift_options') && !shown('price_breakdown'))
    return '(Note from the Giftie app, not the user: you searched the catalog but showed no gift cards. If you are recommending products, call present_options with them now and keep your text to one short sentence without prices. If nothing fits, say so in one sentence and ask one question.)'
  // A shipping line means a physical gift: it needs the slot picker before approval
  const physical = blocks.some(
    (b) => b.kind === 'price_breakdown' && (b as PriceBlock).lines.some((l) => l.label === 'Phí giao hàng'),
  )
  if (physical && !shown('slot_picker'))
    return '(Note from the Giftie app, not the user: this gift needs delivery, but no slot picker was shown. Call get_delivery_slots with the recipientId and the gift now, then ask the user to pick a time in one short sentence.)'
  return undefined
}

type PriceBlock = Extract<UiBlock, { kind: 'price_breakdown' }>

const nudgesFor =
  (message: string) =>
  (turn: { toolsUsed: string[]; blocks: UiBlock[] }): string | undefined => {
    const first = showSearchedGifts(turn)
    if (first) return first
    if (SLOT_PICK.test(message.trim()) && !turn.toolsUsed.includes('request_approval'))
      return '(Note from the Giftie app, not the user: the user just picked a delivery slot. Call request_approval now with the chosen productIds, recipientId, this slot and the cardId if a card was written.)'
    return undefined
  }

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

  try {
    const userId = user.userId
    const id = conversationId ?? newId('conv')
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
    const preBlocks = pre.blocks
    const preTraces = pre.traces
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
    })

    // Save the turn: UI messages, the model history, and one AgentTrace per tool step (B1.8)
    const traces = [...preTraces, ...result.traces]
    const now = new Date().toISOString()
    const chat: ChatMessage[] = [
      ...(conversation?.messages ?? []),
      { role: 'user' as const, text: message, createdAt: startedAt },
      {
        role: 'assistant' as const,
        text: result.text || undefined,
        blocks: preBlocks.length + result.blocks.length ? [...preBlocks, ...result.blocks] : undefined,
        createdAt: now,
      },
    ].slice(-MAX_CHAT_MESSAGES)
    const saved: Conversation = {
      id,
      title: conversation?.title ?? message.slice(0, 60),
      messages: chat,
      updatedAt: now,
    }
    const traceBase = log?.traceCount ?? 0
    await Promise.all([
      putItem({ pk: pk.user(userId), sk: sk('CONV', id) }, 'CONV', saved, userId),
      putItem(
        logKey,
        'CONVLOG',
        { messages: trimHistory(history), traceCount: traceBase + traces.length },
        userId,
      ),
      batchWrite(
        traces.map((t, i) => {
          const n = traceBase + i + 1
          return item(
            { pk: pk.user(userId), sk: sk('TRACE', `${id}#${String(n).padStart(4, '0')}`) },
            'TRACE',
            { ...t, step: n, id: `${id}-${n}`, conversationId: id },
            userId,
          )
        }),
      ),
    ])
    emit({ type: 'done', conversationId: id })
  } catch (err) {
    const name = (err as Error).name
    const throttled = name === 'ThrottlingException' || name === 'ServiceQuotaExceededException'
    console.error(JSON.stringify({ msg: 'agent turn failed', error: (err as Error).stack ?? String(err) }))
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
    out.end()
  }
})
