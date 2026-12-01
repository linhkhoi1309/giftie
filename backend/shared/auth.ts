import { CognitoJwtVerifier } from 'aws-jwt-verify'
import type { LambdaFunctionURLEvent } from 'aws-lambda'

// Function URLs are public (auth NONE); every non-public route verifies the Cognito access token here.
// Created on first use, so importing this module (e.g. isAdmin in tests) needs no pool config
let verifier: ReturnType<typeof makeVerifier> | undefined
const makeVerifier = () =>
  CognitoJwtVerifier.create({
    userPoolId: process.env.USER_POOL_ID ?? '',
    clientId: process.env.USER_POOL_CLIENT_ID ?? '',
    tokenUse: 'access',
  })

export interface AuthUser {
  // Cognito username ("khoi", "lan", "hung"): the userId in DynamoDB keys (USER#<userId>), stable when the pool is recreated
  userId: string
  sub: string
  groups: string[] // Cognito groups from the access token ("admin")
}

export class Unauthorized extends Error {}

// Throws Unauthorized when the bearer token is missing, expired or from another pool/client.
// The JWKS is fetched once per cold start and cached.
export async function requireUser(event: LambdaFunctionURLEvent): Promise<AuthUser> {
  const header = event.headers.authorization ?? event.headers.Authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw new Unauthorized('missing token')
  try {
    const payload = await (verifier ??= makeVerifier()).verify(token)
    const groups = payload['cognito:groups']
    return { userId: payload.username, sub: payload.sub, groups: Array.isArray(groups) ? groups.map(String) : [] }
  } catch (err) {
    throw new Unauthorized((err as Error).message)
  }
}

// The admin dashboard (GET /admin/overview): only accounts in the Cognito group "admin" (infra/admin.sh)
export const isAdmin = (user: Pick<AuthUser, 'groups'>) => user.groups.includes('admin')
