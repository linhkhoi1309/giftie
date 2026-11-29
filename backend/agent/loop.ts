import type { ContentBlock, Message, ToolConfiguration, ToolResultBlock } from '@aws-sdk/client-bedrock-runtime'
import type { AgentEvent, AgentTrace, UiBlock } from '../../src/shared/contracts'
import { messageLanguage } from './preflight'
import { coerce, validate } from './schema'
import type { AnyTool, ToolCtx } from './tools'

// One agent turn (PLAN.md §4.1): model → tool calls → run tools → feed results back → repeat, at most
// MAX_MODEL_CALLS times. Streams `step`, `message` and `ui` events as it goes. The model call is injected, so the
// loop is tested without Bedrock (loop.test.ts) and the handler can add retries and fallbacks around it.

export const MAX_MODEL_CALLS = 8

// system: one text, or [fixed, per-user] so the fixed part can be cached (agent/prompt.ts)
export type Converse = (req: {
  system: string | [string, string]
  messages: Message[]
  toolConfig: ToolConfiguration
}) => Promise<{
  message: Message
  stopReason?: string
  usage?: Usage
}>

export interface Usage {
  inputTokens: number
  outputTokens: number
  cacheReadInputTokens?: number
  cacheWriteInputTokens?: number
}

export type TraceRow = Omit<AgentTrace, 'id' | 'conversationId'>

// A reminder for the model, optionally with the tool its next call must use
export type Nudge = string | { text: string; tool?: string }

export interface TurnResult {
  text: string // what the assistant said this turn, for the saved ChatMessage
  blocks: UiBlock[]
  traces: TraceRow[]
  modelCalls?: number
  usage?: Usage // summed over the turn's model calls (per-turn log, B4.11e)
  outOfTime?: boolean
}

// Nova wraps its reasoning in <thinking>…</thinking>; the user only sees what's outside it
export function stripThinking(text: string): string {
  return text
    .replace(/<thinking>[\s\S]*?<\/thinking>/g, '')
    .replace(/<thinking>[\s\S]*$/, '')
    .replace(/<\/?response>/g, '')
    .trim()
}

// The chat bubble shows plain text (whitespace kept), and Nova writes markdown despite the prompt:
// drop bold/italic markers and headings, turn list markers into "•"
export function plainText(text: string): string {
  return stripThinking(text)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function toolConfig(tools: AnyTool[]): ToolConfiguration {
  return {
    tools: tools.map((t) => ({
      toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.input as never } },
    })),
  }
}

const brief = (v: unknown, max = 120) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

// Bedrock wants a JSON object as a tool result
const asJson = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : { result: v })

export async function runTurn(opts: {
  converse: Converse
  tools: AnyTool[]
  system: string | [string, string]
  messages: Message[] // full history, ending with the new user message; extended in place
  ctx: ToolCtx
  emit: (e: AgentEvent) => void
  now?: () => number
  // Checked when the model wants to stop; a returned reminder is sent back once (as a user note) and its reply
  // replaces the held-back text. Used to make sure recommended products are shown as cards. A nudge that names a
  // tool also forces the next call to use it (toolChoice): evals showed Nova answering a plain reminder with text again.
  nudge?: (turn: { toolsUsed: string[]; blocks: UiBlock[]; text?: string }) => Nudge | undefined
  // Last edit of each text before it's shown, given the UI blocks already shown this turn
  filterText?: (text: string, blocks: UiBlock[]) => string
  // Epoch ms after which no new model call starts (B4.11e): the turn ends with a friendly message and is still saved
  deadline?: number
}): Promise<TurnResult> {
  const { converse, tools, system, messages, ctx, emit, now = Date.now, nudge, filterText, deadline } = opts
  const toolsUsed: string[] = []
  // Up to two different reminders per turn: a forced search can need a second one to show the cards (eval
  // new-group-fund), but the same reminder is never sent twice
  const nudgesSent: string[] = []
  const config = toolConfig(tools)
  const said: string[] = []
  const blocks: UiBlock[] = []
  const traces: TraceRow[] = []
  let stepNo = 0
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheWriteInputTokens: 0 }
  let modelCalls = 0
  let forceTool: string | undefined
  // A forced tool the model or the API refuses (ValidationException) falls back to a normal call
  const callModel = async (tool?: string) => {
    if (!tool) return converse({ system, messages, toolConfig: config })
    try {
      return await converse({ system, messages, toolConfig: { ...config, toolChoice: { tool: { name: tool } } } })
    } catch (err) {
      if ((err as Error).name !== 'ValidationException') throw err
      return converse({ system, messages, toolConfig: config })
    }
  }
  const done =(extra: Partial<TurnResult> = {}): TurnResult => ({
    text: said.join('\n\n'),
    blocks,
    traces,
    modelCalls,
    usage,
    ...extra,
  })

  for (let call = 0; call < MAX_MODEL_CALLS; call++) {
    if (call > 0 && deadline !== undefined && now() > deadline) {
      const text =
        ctx.lang === 'en'
          ? "Sorry, this is taking longer than usual. What I've shown so far is saved; tell me what to do next."
          : 'Xin lỗi, việc này đang lâu hơn bình thường. Những gì đã hiện vẫn được lưu, bạn nhắn tiếp giúp mình nhé.'
      emit({ type: 'message', text })
      said.push(text)
      return done({ outOfTime: true })
    }
    const { message, stopReason, usage: u } = await callModel(forceTool)
    forceTool = undefined
    modelCalls++
    if (u) {
      usage.inputTokens += u.inputTokens ?? 0
      usage.outputTokens += u.outputTokens ?? 0
      usage.cacheReadInputTokens = (usage.cacheReadInputTokens ?? 0) + (u.cacheReadInputTokens ?? 0)
      usage.cacheWriteInputTokens = (usage.cacheWriteInputTokens ?? 0) + (u.cacheWriteInputTokens ?? 0)
    }
    messages.push(message)

    const texts = (message.content ?? []).map((b) => (b.text ? plainText(b.text) : '')).filter(Boolean)
    const uses = (message.content ?? []).flatMap((b) => (b.toolUse ? [b.toolUse] : []))
    const stopping = stopReason !== 'tool_use' || !uses.length

    const reminder = stopping && nudgesSent.length < 2 && call < MAX_MODEL_CALLS - 1 ? nudge?.({ toolsUsed, blocks, text: texts.join('\n') }) : undefined
    const { text, tool } = typeof reminder === 'string' ? { text: reminder, tool: undefined } : (reminder ?? {})
    if (text && !nudgesSent.includes(text)) {
      nudgesSent.push(text)
      messages.push({ role: 'user', content: [{ text }] })
      if (tool && tools.some((t) => t.name === tool)) forceTool = tool
      continue // the held-back text is never shown; the corrected reply is
    }

    for (const raw of texts) {
      const text = filterText ? filterText(raw, blocks) : raw
      if (!text) continue
      said.push(text)
      emit({ type: 'message', text })
    }
    // Eval english-reply 29/11: Nova's only sentence restated prices, the filter dropped it, and the cards came with
    // no word at all. Say one short line instead, in the language the user wrote in.
    if (stopping && !said.length && blocks.some((b) => b.kind === 'gift_options')) {
      const text =
        (messageLanguage(ctx.userMessage) ?? ctx.lang) === 'en'
          ? 'Here are a few ideas. Which one do you like?'
          : 'Đây là vài gợi ý cho bạn. Bạn thích món nào?'
      said.push(text)
      emit({ type: 'message', text })
    }
    if (stopping) return done()

    const results: ContentBlock[] = []
    let endTurn = false
    let endSay: string | undefined
    for (const use of uses) {
      const tool = tools.find((t) => t.name === use.name)
      const stepId = `s${++stepNo}`
      toolsUsed.push(use.name ?? '')
      const label = tool ? tool.label(ctx.lang, use.input ?? {}) : (use.name ?? 'tool')
      emit({ type: 'step', stepId, tool: use.name ?? '', label, status: 'running' })
      const started = now()

      let status: ToolResultBlock['status'] = 'success'
      let result: unknown
      let output: string
      let inputSummary = brief(use.input ?? {})
      let checks: { label: string; output: string }[] = []
      if (!tool) {
        status = 'error'
        result = { error: `Unknown tool ${use.name}. Available: ${tools.map((t) => t.name).join(', ')}` }
        output = 'unknown tool'
      } else {
        const input = coerce(tool.input, use.input ?? {})
        const errors = validate(tool.input, input)
        inputSummary = tool.summarize && !errors.length ? tool.summarize(input) : brief(input)
        if (errors.length) {
          status = 'error'
          result = { error: 'Invalid input, fix these and call again', details: errors }
          output = `invalid input: ${errors.join('; ')}`
        } else {
          try {
            const outcome = await tool.run(input, ctx)
            result = outcome.result
            output = outcome.summary
            for (const b of outcome.blocks ?? []) {
              blocks.push(b)
              emit({ type: 'ui', block: b })
            }
            endTurn ||= !!outcome.endTurn
            if (outcome.endTurn && outcome.say) endSay = outcome.say
            checks = outcome.guardrails ?? []
          } catch (err) {
            console.error(JSON.stringify({ msg: 'tool failed', tool: use.name, error: (err as Error).stack }))
            status = 'error'
            result = { error: 'The tool failed. Tell the user briefly and offer to try again.' }
            output = 'error'
          }
        }
      }

      const ms = now() - started
      emit({
        type: 'step',
        stepId,
        tool: use.name ?? '',
        label,
        status: status === 'error' ? 'error' : 'done',
        ms,
        input: inputSummary,
        output: brief(output),
        guardrail: tool?.guardrail || undefined,
      })
      traces.push({
        step: stepNo,
        tool: use.name ?? '',
        inputSummary,
        outputSummary: brief(output),
        ms,
        guardrail: tool?.guardrail || undefined,
      })
      // Safety checks the tool made show as their own steps (trace panel "Safety checks")
      for (const check of checks) {
        const id = `s${++stepNo}`
        const out = brief(check.output)
        emit({
          type: 'step',
          stepId: id,
          tool: 'guardrail',
          label: check.label,
          status: 'done',
          ms: 0,
          input: use.name,
          output: out,
          guardrail: true,
        })
        traces.push({
          step: stepNo,
          tool: 'guardrail',
          inputSummary: use.name ?? '',
          outputSummary: out,
          ms: 0,
          guardrail: true,
        })
      }
      results.push({ toolResult: { toolUseId: use.toolUseId, status, content: [{ json: asJson(result) as never }] } })
    }
    // Results always go into the history, so the conversation stays valid for the next turn
    messages.push({ role: 'user', content: results })
    if (endTurn) {
      // A tool that ends the turn may give its own one-liner ("review it and confirm with your PIN") for when the
      // model said nothing; it goes into the history too, so the conversation keeps alternating user/assistant
      if (endSay && !said.length) {
        emit({ type: 'message', text: endSay })
        said.push(endSay)
        messages.push({ role: 'assistant', content: [{ text: endSay }] })
      }
      return done()
    }
  }

  const fallback =
    ctx.lang === 'en'
      ? 'This is taking more steps than expected. Could you tell me a bit more about what you need?'
      : 'Mình cần thêm chút thông tin để làm tiếp. Bạn nói rõ hơn giúp mình nhé?'
  emit({ type: 'message', text: fallback })
  said.push(fallback)
  return done()
}

// A new user message joins a trailing tool-result message (Bedrock requires user/assistant to alternate)
export function appendUserText(messages: Message[], text: string): void {
  const last = messages.at(-1)
  if (last?.role === 'user') last.content = [...(last.content ?? []), { text }]
  else messages.push({ role: 'user', content: [{ text }] })
}

// Keeps the history under the item size limit: the last `max` messages, starting at a user message that
// carries text (a history can't open with tool results whose tool calls were cut off)
export function trimHistory(messages: Message[], max = 40): Message[] {
  if (messages.length <= max) return messages
  let start = messages.length - max
  while (
    start < messages.length &&
    !(messages[start].role === 'user' && (messages[start].content ?? []).every((b) => !b.toolResult))
  )
    start++
  return messages.slice(start)
}
