import { DeleteCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { TABLE_NAME, doc, pk, sk } from '../shared/db'

// Operational guards for the agent (PLAN.md §10, B4.11/B4.11d). The account runs at most 10 Lambdas at once and
// every streaming chat holds one, so one person spamming would starve the demo for everyone else.
// - Rate limit: turns per user per clock hour, counted in DynamoDB (an atomic ADD), expiring with TTL.
// - One turn at a time per conversation: a second message while a turn is streaming would overwrite its history
//   when both save. A short lock item, taken at the start and released at the end, refuses it with 409; it also
//   expires on its own if a Lambda dies mid-turn.

export const TURNS_PER_HOUR = Number(process.env.AGENT_TURNS_PER_HOUR ?? 40)
export const LOCK_SECONDS = 100 // a bit more than the agent Lambda's 90 s timeout

const epoch = (d: Date) => Math.floor(d.getTime() / 1000)

// The counter's bucket: one per UTC hour
export const rateBucket = (now: Date) => now.toISOString().slice(0, 13)

export async function countTurn(userId: string, now = new Date()): Promise<{ allowed: boolean; count: number }> {
  const { Attributes } = await doc.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { pk: pk.user(userId), sk: sk('RATE', rateBucket(now)) },
      UpdateExpression: 'ADD turns :one SET model = :model, #owner = :owner, #ttl = :ttl',
      ExpressionAttributeNames: { '#owner': 'owner', '#ttl': 'ttl' },
      ExpressionAttributeValues: { ':one': 1, ':model': 'RATE', ':owner': userId, ':ttl': epoch(now) + 2 * 3600 },
      ReturnValues: 'UPDATED_NEW',
    }),
  )
  const count = Number(Attributes?.turns ?? 1)
  return { allowed: count <= TURNS_PER_HOUR, count }
}

// true if this turn holds the conversation now
export async function lockConversation(userId: string, conversationId: string, token: string, now = new Date()): Promise<boolean> {
  try {
    await doc.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          pk: pk.user(userId),
          sk: sk('LOCK', conversationId),
          model: 'LOCK',
          owner: userId,
          token,
          expiresAt: epoch(now) + LOCK_SECONDS,
          ttl: epoch(now) + LOCK_SECONDS + 3600,
        },
        ConditionExpression: 'attribute_not_exists(pk) OR expiresAt < :now',
        ExpressionAttributeValues: { ':now': epoch(now) },
      }),
    )
    return true
  } catch (err) {
    if ((err as Error).name === 'ConditionalCheckFailedException') return false
    throw err
  }
}

// Only the turn that took the lock releases it
export async function unlockConversation(userId: string, conversationId: string, token: string): Promise<void> {
  try {
    await doc.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { pk: pk.user(userId), sk: sk('LOCK', conversationId) },
        ConditionExpression: '#token = :token',
        ExpressionAttributeNames: { '#token': 'token' },
        ExpressionAttributeValues: { ':token': token },
      }),
    )
  } catch (err) {
    if ((err as Error).name !== 'ConditionalCheckFailedException') throw err
  }
}

// Conversations and traces hold family details: they expire 30 days after their last turn (B4.11e)
export const RETENTION_DAYS = 30
export const retentionTtl = (now = new Date()) => epoch(now) + RETENTION_DAYS * 86_400
