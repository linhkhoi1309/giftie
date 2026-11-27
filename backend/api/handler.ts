import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda'
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { json } from '../shared/http'

const db = new DynamoDBClient({})
const TABLE_NAME = process.env.TABLE_NAME ?? 'giftie'

// REST router for the PWA (PLAN.md §2). Routes are added per task; /health proves Lambda → DynamoDB works.
export async function handler(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const { method, path } = event.requestContext.http

  if (method === 'GET' && path === '/health') {
    const { Table } = await db.send(new DescribeTableCommand({ TableName: TABLE_NAME }))
    return json(200, { ok: true, table: Table?.TableStatus, time: new Date().toISOString() })
  }

  return json(404, { error: 'not_found', method, path })
}
