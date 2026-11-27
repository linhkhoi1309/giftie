import { fetchAuthSession } from 'aws-amplify/auth'
import type { AgentEvent, AgentRequest } from '../shared/contracts'
import { createNdjsonParser } from './ndjson'

// Function URL of the `agent` Lambda. Unset → the scripted mock agent.
export const AGENT_URL = import.meta.env.VITE_AGENT_URL ?? ''

async function* networkStream(req: AgentRequest, signal: AbortSignal): AsyncGenerator<string> {
  const token = (await fetchAuthSession()).tokens?.accessToken?.toString()
  const res = await fetch(AGENT_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(req),
    signal,
  })
  if (res.status === 429) throw Object.assign(new Error('throttled'), { code: 'throttled' })
  if (!res.ok || !res.body) throw new Error(`agent ${res.status}`)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    yield value
  }
}

// Streams one agent turn, calling onEvent for each event. Always ends with a `done` or `error` event,
// including on network failures, so the UI has one place to handle endings.
export async function streamAgent(req: AgentRequest, onEvent: (e: AgentEvent) => void, signal: AbortSignal) {
  const parser = createNdjsonParser<AgentEvent>()
  let ended = false
  const emit = (e: AgentEvent) => {
    if (e.type === 'done' || e.type === 'error') ended = true
    onEvent(e)
  }
  try {
    // The mock is loaded lazily so it stays out of the production bundle's critical path.
    const source = AGENT_URL ? networkStream(req, signal) : (await import('../mocks/agentMock')).mockAgentStream(req, signal)
    for await (const chunk of source) parser.push(chunk).forEach(emit)
    parser.flush().forEach(emit)
    if (!ended) emit({ type: 'error', message: '', retryable: true, code: 'internal' })
  } catch (err) {
    if (signal.aborted) return
    const throttled = (err as { code?: string }).code === 'throttled'
    emit({ type: 'error', message: '', retryable: true, code: throttled ? 'throttled' : 'internal' })
  }
}
