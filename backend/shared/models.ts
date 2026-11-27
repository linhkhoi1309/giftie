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

// Cheap sub-tasks (catalog ranking, scam-link triage)
export const FAST_MODEL_ID = 'apac.amazon.nova-micro-v1:0'

// P2 AI card backgrounds: no image model is available to the Lambda role (Nova Canvas is end-of-life,
// Titan Image and Stability are outside the role's policy). Blocked unless the organisers change the role.
export const IMAGE_MODEL_ID: string | null = null
