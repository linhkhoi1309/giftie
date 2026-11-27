import { CognitoJwtVerifier } from 'aws-jwt-verify'
import type { LambdaFunctionURLEvent } from 'aws-lambda'

// Function URLs are public (auth NONE); every non-public route verifies the Cognito access token here.
const verifier = CognitoJwtVerifier.create({
  userPoolId: process.env.USER_POOL_ID ?? '',
  clientId: process.env.USER_POOL_CLIENT_ID ?? '',
  tokenUse: 'access',
})

export interface AuthUser {
  // Cognito username ("khoi", "lan", "hung"): the userId in DynamoDB keys (USER#<userId>), stable when the pool is recreated
  userId: string
  sub: string
}

export class Unauthorized extends Error {}

// Throws Unauthorized when the bearer token is missing, expired or from another pool/client.
// The JWKS is fetched once per cold start and cached.
export async function requireUser(event: LambdaFunctionURLEvent): Promise<AuthUser> {
  const header = event.headers.authorization ?? event.headers.Authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw new Unauthorized('missing token')
  try {
    const payload = await verifier.verify(token)
    return { userId: payload.username, sub: payload.sub }
  } catch (err) {
    throw new Unauthorized((err as Error).message)
  }
}
