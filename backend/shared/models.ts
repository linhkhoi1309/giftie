// Bedrock models for the contest account (968055598158). See PLAN.md §2.1.
// Lambdas run as `hackathon-bedrock-lambda`, which may only call amazon.nova-* and amazon.titan-embed-*.
// If the organisers allow Claude on that role, switch AGENT/FAST to
// 'global.anthropic.claude-sonnet-4-6' / 'global.anthropic.claude-haiku-4-5-20251001-v1:0'.
//
// Tested from a Lambda on 27/11/2026 (B0.2): Nova Micro, Lite, Pro (apac.*) and Nova 2 Lite (global.*) all made a
// correct search_catalog tool call (budget 500000, tea_coffee). Nova 2 Lite was the fastest (~1 s) with the most
// natural Vietnamese; none wrote valid lục bát in one shot. Nova Premier and Nova Canvas are end-of-life.
export const BEDROCK_REGION = 'ap-southeast-1'

// Agent loop + card/poem writing
export const AGENT_MODEL_ID = 'global.amazon.nova-2-lite-v1:0'

// Regional fallback when the global profile is refused (B0.2: correct tool calls, ~1.4 s, stiffer wording)
export const AGENT_FALLBACK_MODEL_ID = 'apac.amazon.nova-pro-v1:0'

// Cheap sub-tasks (catalog ranking, scam-link triage)
export const FAST_MODEL_ID = 'apac.amazon.nova-micro-v1:0'

// P2 AI card backgrounds: the Lambda role can't call any image model, and no text-to-image model exists in the
// two regions open to us. Backgrounds are pre-generated from CloudShell (as our user) by infra/gen-backgrounds.sh
// with Stability Control Sketch / Style Guide, then shipped as static assets. Not used by Lambdas.
export const IMAGE_MODEL_REGION = 'us-east-1'
export const IMAGE_MODEL_IDS = {
  sketch: 'us.stability.stable-image-control-sketch-v1:0',
  styleGuide: 'us.stability.stable-image-style-guide-v1:0',
}
