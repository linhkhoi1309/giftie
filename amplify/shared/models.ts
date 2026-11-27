// Bedrock models verified on this AWS account (27/11/2026, region ap-southeast-1).
// Sonnet 5.x / Haiku 5.5 / Opus are listed but return AccessDenied for this account.
export const BEDROCK_REGION = 'ap-southeast-1'

// Agent loop + card/poem writing
export const AGENT_MODEL_ID = 'global.anthropic.claude-sonnet-4-6'

// Cheap sub-tasks (catalog ranking, scam-link triage)
export const FAST_MODEL_ID = 'global.anthropic.claude-haiku-4-5-20251001-v1:0'

// P2 AI card backgrounds. Nova Canvas is not offered to this account; Stability Image Core is (us-west-2 only).
// Not yet test-invoked: it may need a one-time model access / Marketplace subscription in the console.
export const IMAGE_MODEL_REGION = 'us-west-2'
export const IMAGE_MODEL_ID = 'stability.stable-image-core-v1:1'
