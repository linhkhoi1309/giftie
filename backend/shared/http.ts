import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda'

// CORS is configured on the Function URL itself (infra/setup.sh), so responses only carry the body.
export function json(statusCode: number, body: unknown): LambdaFunctionURLResult {
  return body === undefined
    ? { statusCode: statusCode === 200 ? 204 : statusCode }
    : { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

// Thrown by handlers; becomes { error: code, message } with the status (ApiError in src/shared/contracts.ts)
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message = code) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const notFound = () => new HttpError(404, 'not_found', 'Not found')
export const badRequest = (message: string) => new HttpError(400, 'bad_request', message)

export function parseBody(event: LambdaFunctionURLEvent): unknown {
  if (!event.body) return undefined
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body
  try {
    return JSON.parse(raw)
  } catch {
    throw badRequest('Body is not valid JSON')
  }
}
