import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import demo from '../../src/shared/demo-accounts.json'
import { TABLE_NAME, doc, getItem, pk, sk, updateItem } from './db'
import { HttpError } from './http'

// PIN attempt limit: after MAX_TRIES wrong PINs in a row, every PIN check (payments, raising a limit) is refused
// for LOCK_MINUTES. The lock is short because judges share the demo accounts and the demo PIN is public: it has to
// stop brute force (10^6 PINs) without locking a judge out of the demo for long. "Reset demo data" clears it, since
// the guard lives in the user's partition. Times are real, not the time-machine clock.

export const MAX_TRIES = 5
export const LOCK_MINUTES = 5

interface PinGuard {
  failures: number
  lockedUntil?: string
}

export const wrongPin = () => new HttpError(403, 'wrong_pin', 'Wrong PIN')
const pinLocked = (until: string) =>
  new HttpError(429, 'pin_locked', `Too many wrong PINs; try again after ${until}`)

const guardKey = (userId: string) => ({ pk: pk.user(userId), sk: sk('PINGUARD') })

// What a wrong PIN leads to, given the failure count after counting it
export function afterWrongPin(failures: number, now: Date): PinGuard | undefined {
  if (failures < MAX_TRIES) return undefined
  return { failures: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() }
}

export async function checkPin(userId: string, pin: unknown, now = new Date()): Promise<void> {
  const guard = await getItem<PinGuard>(guardKey(userId))
  if (guard?.lockedUntil && guard.lockedUntil > now.toISOString()) throw pinLocked(guard.lockedUntil)

  if (pin === demo.pin) {
    if (guard?.failures) await updateItem(guardKey(userId), { failures: 0 })
    return
  }

  // Count atomically, so parallel guesses can't share one attempt
  const { Attributes } = await doc.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: guardKey(userId),
      UpdateExpression: 'ADD failures :one SET model = :model, #owner = :owner',
      ExpressionAttributeNames: { '#owner': 'owner' },
      ExpressionAttributeValues: { ':one': 1, ':model': 'PINGUARD', ':owner': userId },
      ReturnValues: 'UPDATED_NEW',
    }),
  )
  const lock = afterWrongPin(Number(Attributes?.failures ?? 1), now)
  if (!lock) throw wrongPin()
  await updateItem(guardKey(userId), { ...lock })
  throw pinLocked(lock.lockedUntil!)
}
