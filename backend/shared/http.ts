import type { LambdaFunctionURLResult } from 'aws-lambda'

// CORS is configured on the Function URL itself (infra/setup.sh), so responses only carry the body.
export function json(statusCode: number, body: unknown): LambdaFunctionURLResult {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}
