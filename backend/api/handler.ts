import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda'
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { ApiResponse } from '../../src/shared/contracts'
import { Unauthorized, isAdmin, requireUser } from '../shared/auth'
import { findStoredProfile } from '../shared/repo'
import { TABLE_NAME } from '../shared/db'
import { HttpError, json, parseBody } from '../shared/http'
import { isPublicPath, match, type Ctx } from './router'
import { routes } from './routes'

const db = new DynamoDBClient({})
const routeKeys = Object.keys(routes)

// REST router for the PWA (PLAN.md §2). /health proves Lambda → DynamoDB works; everything else is in routes.ts.
export async function handler(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const { method, path } = event.requestContext.http

  if (method === 'GET' && path === '/health') {
    const { Table } = await db.send(new DescribeTableCommand({ TableName: TABLE_NAME }))
    const body: ApiResponse<'GET /health'> = { ok: true, table: Table?.TableStatus, time: new Date().toISOString() }
    return json(200, body)
  }

  try {
    // Authenticate before routing, so an anonymous caller can't probe which routes exist
    let user
    if (!isPublicPath(path)) {
      try {
        user = await requireUser(event)
      } catch (err) {
        if (err instanceof Unauthorized) return json(401, { error: 'unauthorized', message: err.message })
        throw err
      }
    }

    // An account an admin disabled can do nothing (docs/PARTNERS.md §2); admins are never blocked
    if (user && !isAdmin(user) && (await findStoredProfile(user.userId))?.disabled)
      return json(403, { error: 'account_disabled', message: 'This account is disabled' })

    const found = match(routeKeys, method, path)
    if (!found) return json(404, { error: 'no_route', message: `${method} ${path} is not implemented` })

    const handle = routes[found.route as keyof typeof routes] as unknown as (ctx: Ctx<boolean>) => Promise<unknown>
    const ctx: Ctx<boolean> = {
      params: found.params,
      query: (event.queryStringParameters ?? {}) as Record<string, string>,
      body: parseBody(event),
      user,
    }
    return json(200, await handle(ctx))
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.code, message: err.message })
    console.error(JSON.stringify({ msg: 'unhandled', method, path, error: (err as Error).stack ?? String(err) }))
    return json(500, { error: 'internal', message: 'Something went wrong' })
  }
}
