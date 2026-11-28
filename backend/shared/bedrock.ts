import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { AGENT_FALLBACK_MODEL_ID, AGENT_MODEL_ID, BEDROCK_REGION } from './models'

// One-shot text generation (card writer). Same model choice and fallback as the agent: Nova 2 Lite through the
// global profile, Nova Pro in-region if that route is refused.

const bedrock = new BedrockRuntimeClient({ region: BEDROCK_REGION })
let modelId = AGENT_MODEL_ID

export type Generate = (req: {
  system: string
  prompt: string
  temperature: number
  maxTokens?: number
}) => Promise<string>

export const generateText: Generate = async ({ system, prompt, temperature, maxTokens = 400 }) => {
  const send = (id: string) =>
    bedrock.send(
      new ConverseCommand({
        modelId: id,
        system: [{ text: system }],
        messages: [{ role: 'user', content: [{ text: prompt }] }],
        inferenceConfig: { maxTokens, temperature },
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
    modelId = AGENT_FALLBACK_MODEL_ID
    out = await send(modelId)
  }
  return (out.output?.message?.content ?? []).map((b) => b.text ?? '').join('')
}
