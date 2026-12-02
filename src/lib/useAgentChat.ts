import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentContext, AgentEvent, AgentRequest, Conversation, UiBlock } from '../shared/contracts'
import { streamAgent } from './agentStream'

export interface StepState {
  stepId: string
  tool: string
  label: string
  status: 'running' | 'done' | 'error'
  ms?: number
  input?: string
  output?: string
  guardrail?: boolean
}

export type TurnPart = { type: 'text'; text: string } | { type: 'block'; block: UiBlock }

export type ChatItem =
  | { id: string; role: 'user'; text: string }
  | {
      id: string
      role: 'assistant'
      request: AgentRequest
      steps: StepState[]
      parts: TurnPart[]
      status: 'streaming' | 'done' | 'error'
      error?: { message: string; retryable: boolean; code?: string }
    }

export type AssistantTurn = Extract<ChatItem, { role: 'assistant' }>

let seq = 0
const newId = () => `m${Date.now()}-${seq++}`

function applyEvent(turn: AssistantTurn, e: AgentEvent): AssistantTurn {
  switch (e.type) {
    case 'step': {
      const { type: _, ...step } = e
      const exists = turn.steps.some((s) => s.stepId === e.stepId)
      // The done event carries the summaries; keep anything an earlier event already sent
      return {
        ...turn,
        steps: exists ? turn.steps.map((s) => (s.stepId === e.stepId ? { ...s, ...step } : s)) : [...turn.steps, step],
      }
    }
    case 'message': {
      // Consecutive text events merge into one bubble (the model may stream text in pieces).
      const last = turn.parts.at(-1)
      if (last?.type === 'text') return { ...turn, parts: [...turn.parts.slice(0, -1), { type: 'text', text: last.text + e.text }] }
      return { ...turn, parts: [...turn.parts, { type: 'text', text: e.text }] }
    }
    case 'ui':
      return { ...turn, parts: [...turn.parts, { type: 'block', block: e.block }] }
    case 'masked':
      return turn // handled on the user's message (useAgentChat)
    case 'done':
      return { ...turn, status: 'done' }
    case 'error':
      return {
        ...turn,
        status: 'error',
        steps: turn.steps.map((s) => (s.status === 'running' ? { ...s, status: 'error' } : s)),
        error: { message: e.message, retryable: e.retryable, code: e.code },
      }
  }
}

// A saved conversation (GET /conversations/:id) as chat items: the user's (masked) messages and Giftie's replies with
// their cards, which show the order's current state. Steps aren't kept per turn, so reopened turns have none.
export function itemsFromConversation(c: Conversation): ChatItem[] {
  return c.messages.map((m, i): ChatItem => {
    const id = `${c.id}-${i}`
    if (m.role === 'user') return { id, role: 'user', text: m.text ?? '' }
    const parts: TurnPart[] = [
      ...(m.blocks ?? []).map((block): TurnPart => ({ type: 'block', block })),
      ...(m.text ? [{ type: 'text' as const, text: m.text }] : []),
    ]
    return { id, role: 'assistant', request: { conversationId: c.id, message: '' }, steps: [], parts, status: 'done' }
  })
}

// Chat state for the Agent screen: sends messages, streams the reply into an assistant turn, supports retry.
// onConversation reports the id the server gave a new chat, so the page can keep it in the URL (?c=).
export function useAgentChat(onConversation?: (id: string) => void) {
  const [items, setItems] = useState<ChatItem[]>([])
  const [conversationId, setConversationId] = useState<string>()
  const onConversationRef = useRef(onConversation)
  const abortRef = useRef<AbortController | null>(null)
  const streaming = items.some((i) => i.role === 'assistant' && i.status === 'streaming')

  useEffect(() => {
    onConversationRef.current = onConversation
  }, [onConversation])
  useEffect(() => () => abortRef.current?.abort(), [])

  const run = useCallback(
    (turnId: string, request: AgentRequest) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const update = (fn: (t: AssistantTurn) => AssistantTurn) =>
        setItems((prev) => prev.map((i) => (i.id === turnId && i.role === 'assistant' ? fn(i) : i)))
      void streamAgent(
        request,
        (e) => {
          if (e.type === 'done') {
            setConversationId(e.conversationId)
            onConversationRef.current?.(e.conversationId)
          }
          // The message just before this turn is the one the server masked
          if (e.type === 'masked')
            setItems((prev) => {
              const at = prev.findIndex((i) => i.id === turnId)
              return prev.map((i, k) => (k === at - 1 && i.role === 'user' ? { ...i, text: e.text } : i))
            })
          update((t) => applyEvent(t, e))
        },
        controller.signal,
      )
    },
    [],
  )

  const send = useCallback(
    (text: string, context?: AgentContext) => {
      const message = text.trim()
      if (!message || streaming) return
      const request: AgentRequest = { conversationId, message, context }
      const turn: AssistantTurn = { id: newId(), role: 'assistant', request, steps: [], parts: [], status: 'streaming' }
      setItems((prev) => [...prev, { id: newId(), role: 'user', text: message }, turn])
      run(turn.id, request)
    },
    [conversationId, run, streaming],
  )

  const retry = useCallback(
    (turnId: string) => {
      setItems((prev) =>
        prev.map((i) =>
          i.id === turnId && i.role === 'assistant' ? { ...i, steps: [], parts: [], status: 'streaming', error: undefined } : i,
        ),
      )
      const turn = items.find((i): i is AssistantTurn => i.id === turnId && i.role === 'assistant')
      if (turn) run(turnId, turn.request)
    },
    [items, run],
  )

  // Reopen a saved conversation, or start a new one (undefined)
  const load = useCallback((c: Conversation | undefined) => {
    abortRef.current?.abort()
    setItems(c ? itemsFromConversation(c) : [])
    setConversationId(c?.id)
  }, [])

  return { items, send, retry, streaming, load, conversationId }
}
