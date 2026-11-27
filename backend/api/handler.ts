import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda'
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { ApiResponse } from '../../src/shared/contracts'
import { Unauthorized, requireUser } from '../shared/auth'
import { json } from '../shared/http'

const db = new DynamoDBClient({})
const TABLE_NAME = process.env.TABLE_NAME ?? 'giftie'

// REST router for the PWA (PLAN.md §2). Routes are added per task; /health proves Lambda → DynamoDB works.
export async function handler(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const { method, path } = event.requestContext.http

  if (method === 'GET' && path === '/health') {
    const { Table } = await db.send(new DescribeTableCommand({ TableName: TABLE_NAME }))
    const body: ApiResponse<'GET /health'> = { ok: true, table: Table?.TableStatus, time: new Date().toISOString() }
    return json(200, body)
  }

  // Everything below needs a signed-in user (public card / contribute routes go above this line).
  let user
  try {
    user = await requireUser(event)
  } catch (err) {
    if (err instanceof Unauthorized) return json(401, { error: 'unauthorized', message: err.message })
    throw err
  }

  return json(404, { error: 'not_found', method, path, userId: user.userId })
}
