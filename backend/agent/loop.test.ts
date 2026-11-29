import type { Message } from '@aws-sdk/client-bedrock-runtime'
import { describe, expect, it } from 'vitest'
import type { AgentEvent, UserProfile } from '../../src/shared/contracts'
import { MAX_MODEL_CALLS, appendUserText, plainText, runTurn, stripThinking, trimHistory, type Converse } from './loop'
import type { AnyTool, ToolCtx } from './tools'

const ctx: ToolCtx = { userId: 'khoi', profile: {} as UserProfile, lang: 'vi', conversationId: 'c1', userMessage: 'hi' }

const echo: AnyTool = {
  name: 'echo',
  description: 'echo',
  input: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] },
  label: () => 'Đang thử',
  run: async ({ n }: { n: number }) => ({
    result: { doubled: n * 2 },
    summary: `n=${n}`,
    blocks: [{ blockId: 'b1', kind: 'warning', level: 'info', title: 't', detail: 'd' }],
  }),
}

const stop: AnyTool = {
  ...echo,
  name: 'stop',
  run: async () => ({ result: { ok: true }, summary: 'stopped', endTurn: true }),
}

// A scripted model: each call returns the next message
function scripted(replies: Message[]): Converse & { calls: Message[][] } {
  const calls: Message[][] = []
  const fn = async ({ messages }: { messages: Message[] }) => {
    calls.push(structuredClone(messages))
    const message = replies[calls.length - 1] ?? { role: 'assistant', content: [{ text: 'done' }] }
    return { message, stopReason: message.content?.some((b) => b.toolUse) ? 'tool_use' : 'end_turn' }
  }
  return Object.assign(fn, { calls })
}

const toolCall = (name: string, input: unknown, id = 't1'): Message => ({
  role: 'assistant',
  content: [{ text: '<thinking>need data</thinking>' }, { toolUse: { toolUseId: id, name, input: input as never } }],
})

function run(converse: Converse, tools: AnyTool[] = [echo, stop]) {
  const events: AgentEvent[] = []
  const messages: Message[] = [{ role: 'user', content: [{ text: 'hi' }] }]
  let t = 0
  return runTurn({
    converse,
    tools,
    system: 's',
    messages,
    ctx,
    emit: (e) => events.push(e),
    now: () => (t += 5),
  }).then((r) => ({ r, events, messages }))
}

describe('runTurn', () => {
  it('runs a tool, feeds the result back, streams steps, UI and the final text', async () => {
    const model = scripted([toolCall('echo', { n: '21' }), { role: 'assistant', content: [{ text: 'Xong rồi!' }] }])
    const { r, events, messages } = await run(model)
    expect(events.map((e) => e.type)).toEqual(['step', 'ui', 'step', 'message'])
    expect(events[2]).toMatchObject({ status: 'done', input: '{"n":21}', output: 'n=21', ms: 5 })
    // second model call saw the tool result (input coerced from "21")
    const result = model.calls[1].at(-1)!.content![0].toolResult!
    expect(result).toMatchObject({ toolUseId: 't1', status: 'success', content: [{ json: { doubled: 42 } }] })
    expect(r).toMatchObject({ text: 'Xong rồi!', traces: [{ step: 1, tool: 'echo', outputSummary: 'n=21' }] })
    expect(messages).toHaveLength(4)
  })

  it('sends validation errors back to the model instead of running the tool', async () => {
    const model = scripted([toolCall('echo', { m: 1 }), { role: 'assistant', content: [{ text: 'ok' }] }])
    const { events } = await run(model)
    const result = model.calls[1].at(-1)!.content![0].toolResult!
    expect(result.status).toBe('error')
    expect(JSON.stringify(result.content)).toContain('input.n: required')
    expect(events.find((e) => e.type === 'step' && e.status === 'error')).toBeTruthy()
  })

  it('handles unknown tools and stops after a tool that ends the turn', async () => {
    const model = scripted([toolCall('nope', {}), toolCall('stop', { n: 1 }, 't2')])
    const { r, messages } = await run(model)
    expect(model.calls).toHaveLength(2)
    expect(messages.at(-1)!.role).toBe('user') // tool results kept, history stays valid
    expect(r.traces.map((t) => t.outputSummary)).toEqual(['unknown tool', 'stopped'])
  })

  it('emits a tool’s safety checks as their own guardrail steps', async () => {
    const guarded: AnyTool = {
      ...echo,
      name: 'guarded',
      run: async () => ({ result: {}, summary: 'ok', guardrails: [{ label: 'Mô tả là dữ liệu', output: 'Ẩn 1' }] }),
    }
    const model = scripted([toolCall('guarded', { n: 1 }), { role: 'assistant', content: [{ text: 'ok' }] }])
    const { r, events } = await run(model, [guarded])
    expect(events.filter((e) => e.type === 'step' && e.guardrail)).toEqual([
      expect.objectContaining({ tool: 'guardrail', label: 'Mô tả là dữ liệu', output: 'Ẩn 1', status: 'done' }),
    ])
    expect(r.traces.map((x) => [x.step, x.tool, !!x.guardrail])).toEqual([
      [1, 'guarded', false],
      [2, 'guardrail', true],
    ])
  })

  it('holds back a reply the nudge rejects, reminds the model once, and shows the corrected reply', async () => {
    const model = scripted([
      toolCall('echo', { n: 1 }),
      { role: 'assistant', content: [{ text: 'Bộ trà 420k nhé' }] }, // held back
      { role: 'assistant', content: [{ text: 'Đây là 3 gợi ý' }] }, // stopping again: no second nudge
    ])
    const events: AgentEvent[] = []
    const messages: Message[] = [{ role: 'user', content: [{ text: 'hi' }] }]
    const r = await runTurn({
      converse: model,
      tools: [echo],
      system: 's',
      messages,
      ctx,
      emit: (e) => events.push(e),
      nudge: ({ toolsUsed }) => (toolsUsed.includes('echo') ? 'show cards' : undefined),
    })
    expect(events.filter((e) => e.type === 'message')).toEqual([{ type: 'message', text: 'Đây là 3 gợi ý' }])
    expect(r.text).toBe('Đây là 3 gợi ý')
    expect(model.calls[2].at(-1)).toEqual({ role: 'user', content: [{ text: 'show cards' }] })
  })

  it('forces the tool a nudge names on the next call, and drops the force if Bedrock refuses it', async () => {
    const choices: unknown[] = []
    const replies: Message[] = [
      { role: 'assistant', content: [{ text: 'Bạn muốn món nào?' }] }, // held back
      toolCall('echo', { n: 1 }),
      { role: 'assistant', content: [{ text: 'Đây nhé' }] },
    ]
    let i = 0
    const forcedModel: Converse = async ({ toolConfig }) => {
      choices.push(toolConfig.toolChoice)
      const message = replies[i++]
      return { message, stopReason: message.content?.some((b) => b.toolUse) ? 'tool_use' : 'end_turn' }
    }
    const turn = (converse: Converse) =>
      runTurn({
        converse,
        tools: [echo],
        system: 's',
        messages: [{ role: 'user', content: [{ text: 'hi' }] }],
        ctx,
        emit: () => {},
        nudge: ({ toolsUsed }) => (toolsUsed.length ? undefined : { text: 'call echo', tool: 'echo' }),
      })
    const r = await turn(forcedModel)
    expect(choices).toEqual([undefined, { tool: { name: 'echo' } }, undefined])
    expect(r.text).toBe('Đây nhé')

    // A ValidationException on the forced call retries the same call without toolChoice
    i = 0
    choices.length = 0
    const refusing: Converse = async (req) => {
      if (req.toolConfig.toolChoice) {
        choices.push('refused')
        throw Object.assign(new Error('toolChoice not supported'), { name: 'ValidationException' })
      }
      return forcedModel(req)
    }
    expect((await turn(refusing)).text).toBe('Đây nhé')
    expect(choices).toEqual([undefined, 'refused', undefined, undefined])
  })

  it('sends a second, different reminder when the first one leads to another gap, never the same one twice', async () => {
    const model = scripted([
      { role: 'assistant', content: [{ text: 'Nhóm gồm những ai?' }] }, // held back: no search yet
      toolCall('echo', { n: 1 }), // forced search
      { role: 'assistant', content: [{ text: '1. Bộ trà 420k…' }] }, // held back: products in text
      { role: 'assistant', content: [{ text: 'Bạn thích món nào?' }] }, // shown: no third reminder
    ])
    const r = await runTurn({
      converse: model,
      tools: [echo],
      system: 's',
      messages: [{ role: 'user', content: [{ text: 'hi' }] }],
      ctx,
      emit: () => {},
      nudge: ({ toolsUsed }) => (toolsUsed.includes('echo') ? 'show cards' : { text: 'search first', tool: 'echo' }),
    })
    expect(r.text).toBe('Bạn thích món nào?')
    expect(model.calls).toHaveLength(4)
  })

  it('gives up politely after the step cap', async () => {
    const model = scripted(Array.from({ length: 20 }, (_, i) => toolCall('echo', { n: i }, `t${i}`)))
    const { r } = await run(model)
    expect(model.calls).toHaveLength(MAX_MODEL_CALLS)
    expect(r.text).toMatch(/thêm chút thông tin/)
  })
})

describe('helpers', () => {
  it('strips Nova thinking tags', () => {
    expect(stripThinking('<thinking>plan</thinking>Chào bạn!')).toBe('Chào bạn!')
    expect(stripThinking('<thinking>cut off')).toBe('')
  })

  it('turns markdown into plain chat text', () => {
    expect(plainText('**Trà sen**: mẹ thích\n\n\n- Một\n* Hai\n## Tiêu đề')).toBe(
      'Trà sen: mẹ thích\n\n• Một\n• Hai\nTiêu đề',
    )
  })

  it('merges a new message into trailing tool results', () => {
    const m: Message[] = [{ role: 'user', content: [{ toolResult: { toolUseId: 'x', content: [] } }] }]
    appendUserText(m, 'tiếp')
    expect(m).toHaveLength(1)
    expect(m[0].content).toHaveLength(2)
  })

  it('trims history to start at a real user message', () => {
    const m: Message[] = [
      { role: 'user', content: [{ text: 'a' }] },
      { role: 'assistant', content: [{ text: 'b' }] },
      { role: 'user', content: [{ toolResult: { toolUseId: 'x', content: [] } }] },
      { role: 'assistant', content: [{ text: 'c' }] },
      { role: 'user', content: [{ text: 'd' }] },
      { role: 'assistant', content: [{ text: 'e' }] },
    ]
    expect(trimHistory(m, 4).map((x) => x.content![0].text ?? 'tool')).toEqual(['d', 'e'])
    expect(trimHistory(m, 10)).toBe(m)
  })
})
