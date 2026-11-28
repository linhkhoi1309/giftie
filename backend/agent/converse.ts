import { BedrockRuntimeClient, ConverseCommand, type SystemContentBlock } from '@aws-sdk/client-bedrock-runtime'
import { AGENT_FALLBACK_MODEL_ID, AGENT_MODEL_ID, BEDROCK_REGION } from '../shared/models'
import type { Converse } from './loop'

// The agent's Bedrock call (PLAN.md §4.1, B4.11b/B4.11e):
// - Nova 2 Lite through the global profile; if that route is refused (global.* can land in an SCP-denied region,
//   PLAN.md §2.1), the rest of this Lambda's life uses the regional fallback model.
// - Throttling is retried twice with jittered backoff, so a burst of judges doesn't fail every turn at once.
// - Each call is aborted after CALL_TIMEOUT_MS; the turn's own budget is enforced by runTurn's deadline.
// - Prompt caching (PROMPT_CACHE=on): a cache point after the fixed system prompt, so Bedrock reuses it across the
//   ~4–8 calls of a turn and across users. If the model refuses cache points, they're dropped for good.

const bedrock = new BedrockRuntimeClient({ region: BEDROCK_REGION })
export const CALL_TIMEOUT_MS = 20_000

let modelId = AGENT_MODEL_ID
let cacheEnabled = process.env.PROMPT_CACHE === 'on'

export function systemBlocks(system: string | [string, string], cache: boolean): SystemContentBlock[] {
  if (typeof system === 'string') return [{ text: system }]
  const [fixed, user] = system
  return cache
    ? [{ text: fixed }, { cachePoint: { type: 'default' } } as SystemContentBlock, { text: user }]
    : [{ text: `${fixed}\n\n${user}` }]
}

const THROTTLED = ['ThrottlingException', 'ServiceQuotaExceededException', 'ServiceUnavailableException', 'ModelNotReadyException']
const ROUTE_REFUSED = ['AccessDeniedException', 'ValidationException', 'ResourceNotFoundException']

// 400–800 ms, then 1.2–2 s: spread out so retries from parallel turns don't land together
export const backoffMs = (attempt: number, random = Math.random) => (attempt === 0 ? 400 : 1200) * (1 + random() * (attempt === 0 ? 1 : 0.67))

// Any ValidationException while cache points are on: drop them first, before blaming the model route
const isCacheRefusal = (err: Error) => err.name === 'ValidationException'

export function makeConverse(sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): Converse {
  return async ({ system, messages, toolConfig }) => {
    const send = (id: string) => {
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), CALL_TIMEOUT_MS)
      return bedrock
        .send(
          new ConverseCommand({
            modelId: id,
            system: systemBlocks(system, cacheEnabled),
            messages,
            toolConfig,
            inferenceConfig: { maxTokens: 1500, temperature: 0.3 },
          }),
          { abortSignal: abort.signal },
        )
        .finally(() => clearTimeout(timer))
    }

    for (let attempt = 0; ; attempt++) {
      try {
        const out = await send(modelId)
        const u = out.usage
        return {
          message: out.output?.message ?? { role: 'assistant', content: [] },
          stopReason: out.stopReason,
          usage: u && {
            inputTokens: u.inputTokens ?? 0,
            outputTokens: u.outputTokens ?? 0,
            cacheReadInputTokens: u.cacheReadInputTokens,
            cacheWriteInputTokens: u.cacheWriteInputTokens,
          },
        }
      } catch (err) {
        const e = err as Error
        if (cacheEnabled && isCacheRefusal(e)) {
          console.warn(JSON.stringify({ msg: 'prompt caching refused, turning it off', modelId, error: e.message }))
          cacheEnabled = false
          continue
        }
        if (THROTTLED.includes(e.name) && attempt < 2) {
          await sleep(backoffMs(attempt))
          continue
        }
        if (modelId !== AGENT_FALLBACK_MODEL_ID && ROUTE_REFUSED.includes(e.name)) {
          console.warn(JSON.stringify({ msg: 'agent model refused, using fallback', modelId, error: e.name }))
          modelId = AGENT_FALLBACK_MODEL_ID
          continue
        }
        throw err
      }
    }
  }
}

export const currentModelId = () => modelId
