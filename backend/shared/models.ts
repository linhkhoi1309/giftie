// Bedrock models for the contest account (968055598158). See PLAN.md §2.1.
// Lambdas run as `hackathon-bedrock-lambda`, which may only call amazon.nova-* and amazon.titan-embed-*.
// If the organisers allow Claude on that role, switch AGENT/FAST to
// 'global.anthropic.claude-sonnet-4-6' / 'global.anthropic.claude-haiku-4-5-20251001-v1:0'.
export const BEDROCK_REGION = 'ap-southeast-1'

// Agent loop + card/poem writing. NOT YET VERIFIED from a Lambda (task B0.2).
export const AGENT_MODEL_ID = 'apac.amazon.nova-pro-v1:0'

// Cheap sub-tasks (catalog ranking, scam-link triage). Verified callable in ap-southeast-1 on 27/11/2026.
export const FAST_MODEL_ID = 'apac.amazon.nova-lite-v1:0'

// P2 AI card backgrounds. us-west-2 is blocked by the account's SCP. NOT YET VERIFIED (task B0.2).
export const IMAGE_MODEL_REGION = 'us-east-1'
export const IMAGE_MODEL_ID = 'amazon.nova-canvas-v1:0'
