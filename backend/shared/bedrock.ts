import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { AGENT_FALLBACK_MODEL_ID, AGENT_MODEL_ID, BEDROCK_REGION } from './models'

// One-shot text generation (card writer). Same model choice and fallback as the agent: Nova 2 Lite through the
// global profile, Nova Pro in-region if that route is refused.

const bedrock = new BedrockRuntimeClient({ region: BEDROCK_REGION })
let modelId = AGENT_MODEL_ID

export type Reasoning = 'low' | 'medium' | 'high'

export type Generate = (req: {
  system: string
  prompt: string
  temperature: number
  maxTokens?: number
  // Nova 2 extended thinking: the model reasons before answering (slower; reasoning tokens count toward maxTokens,
  // so it gets more room). Dropped on the fallback model, which doesn't support it.
  reasoning?: Reasoning
}) => Promise<string>

export const generateText: Generate = async ({ system, prompt, temperature, maxTokens = 400, reasoning }) => {
  const send = (id: string) => {
    const think = reasoning && id !== AGENT_FALLBACK_MODEL_ID
    return bedrock.send(
      new ConverseCommand({
        modelId: id,
        system: [{ text: system }],
        messages: [{ role: 'user', content: [{ text: prompt }] }],
        // High effort doesn't accept sampling settings
        inferenceConfig: think
          ? reasoning === 'high'
            ? {}
            : { maxTokens: maxTokens + 4000, temperature }
          : { maxTokens, temperature },
        additionalModelRequestFields: think
          ? { reasoningConfig: { type: 'enabled', maxReasoningEffort: reasoning } }
          : undefined,
      }),
    )
  }
  let out
  try {
    out = await send(modelId)
  } catch (err) {
    const name = (err as Error).name
    if (
      modelId === AGENT_FALLBACK_MODEL_ID ||
      (reasoning && name === 'ValidationException') || // a reasoning setting was refused: not a routing problem

      !['AccessDeniedException', 'ValidationException', 'ResourceNotFoundException'].includes(name)
    )
      throw err
    modelId = AGENT_FALLBACK_MODEL_ID
    out = await send(modelId)
  }
  return (out.output?.message?.content ?? []).map((b) => b.text ?? '').join('')
}
