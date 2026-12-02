import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import demo from '../../src/shared/demo-accounts.json'
import { TABLE_NAME, doc, getItem, pk, putItem, sk, updateItem } from './db'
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

// ---------- the user's own PIN ----------
// Self-signed-up accounts choose their own 6-digit PIN (onboarding, Settings); it is stored only as a salted scrypt
// hash. The seeded demo accounts keep the public demo PIN until they set one.

interface StoredPin {
  salt: string
  hash: string
}

const pinKey = (userId: string) => ({ pk: pk.user(userId), sk: sk('PIN') })
export const isDemoUser = (userId: string) => demo.accounts.some((a) => a.username === userId)
export const validPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{6}$/.test(pin)

// Trivial PINs are refused (SPEC §9.2 D2): one repeated digit (111111), or a run up or down (123456, 987654)
export function isWeakPin(pin: string): boolean {
  const d = [...pin].map(Number)
  const steps = d.slice(1).map((x, i) => x - d[i])
  return steps.every((s) => s === 0) || steps.every((s) => s === 1) || steps.every((s) => s === -1)
}

export function hashPin(pin: string, salt = randomBytes(16).toString('hex')): StoredPin {
  return { salt, hash: scryptSync(pin, salt, 32).toString('hex') }
}

export function pinMatches(pin: string, stored: StoredPin): boolean {
  const given = Buffer.from(hashPin(pin, stored.salt).hash, 'hex')
  const want = Buffer.from(stored.hash, 'hex')
  return given.length === want.length && timingSafeEqual(given, want)
}

export const pinNotSet = () => new HttpError(409, 'pin_not_set', 'Create your payment PIN first')

export async function hasPin(userId: string): Promise<boolean> {
  return isDemoUser(userId) || !!(await getItem<StoredPin>(pinKey(userId)))
}

// First PIN: no current one needed. Changing it: the current PIN, with the same wrong-PIN lock as payments.
export async function setPin(userId: string, pin: unknown, currentPin: unknown, now = new Date()): Promise<void> {
  if (!validPin(pin)) throw new HttpError(400, 'invalid_pin', 'The PIN must be 6 digits')
  if (isWeakPin(pin)) throw new HttpError(400, 'weak_pin', 'Choose a PIN that is harder to guess')
  if (await hasPin(userId)) await checkPin(userId, currentPin, now)
  await putItem(pinKey(userId), 'PIN', hashPin(pin), userId)
}

// What a wrong PIN leads to, given the failure count after counting it
export function afterWrongPin(failures: number, now: Date): PinGuard | undefined {
  if (failures < MAX_TRIES) return undefined
  return { failures: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() }
}

export async function checkPin(userId: string, pin: unknown, now = new Date()): Promise<void> {
  const guard = await getItem<PinGuard>(guardKey(userId))
  if (guard?.lockedUntil && guard.lockedUntil > now.toISOString()) throw pinLocked(guard.lockedUntil)

  const stored = await getItem<StoredPin>(pinKey(userId))
  if (!stored && !isDemoUser(userId)) throw pinNotSet()
  const ok = stored ? typeof pin === 'string' && pinMatches(pin, stored) : pin === demo.pin
  if (ok) {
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
