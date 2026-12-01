import demo from '../../src/shared/demo-accounts.json'
import type {
  AgentTrace,
  Card,
  Contribution,
  Conversation,
  Employee,
  GroupFeedItem,
  GroupFund,
  LedgerEntry,
  LedgerKind,
  Notification,
  Occasion,
  Order,
  Persona,
  Recipient,
  UserProfile,
  Voucher,
} from '../../src/shared/contracts'
import { monthOf, shiftedDate, userToday } from './clock'
import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { TABLE_NAME, doc, getItem, getRaw, gsi, item, pk, putItem, queryGsi1, queryModel, sk, strip, updateItem } from './db'

// Typed reads and writes per model (PLAN.md §5). Functions that take a userId only ever touch USER#<userId>,
// which is how ownership is enforced: the route handlers pass the id from the verified token, never from input.

// ---------- profile ----------

// What's stored; monthSpent and today are derived on every read
export type StoredProfile = Omit<UserProfile, 'monthSpent' | 'today'>

const SPEND_KINDS: LedgerKind[] = ['gift_payment', 'transfer', 'contribution', 'auto_buy']

// Net spend in the user's (shifted) current month: payments out minus refunds back
export function monthSpent(ledger: LedgerEntry[], today: string, timeOffsetDays: number): number {
  const month = monthOf(today)
  let spent = 0
  for (const e of ledger) {
    if (monthOf(shiftedDate(e.createdAt, timeOffsetDays)) !== month) continue
    if (SPEND_KINDS.includes(e.kind) && e.amount < 0) spent -= e.amount
    else if (e.kind === 'refund' && e.amount > 0) spent -= e.amount
  }
  return Math.max(0, spent)
}

export function deriveProfile(stored: StoredProfile, ledger: LedgerEntry[], now = new Date()): UserProfile {
  const today = userToday(stored.timeOffsetDays, now)
  return { ...stored, today, monthSpent: monthSpent(ledger, today, stored.timeOffsetDays) }
}

// A signed-in user without a profile yet (before the seed ran for them) gets sensible demo defaults
export function defaultProfile(userId: string): StoredProfile {
  const account = demo.accounts.find((a) => a.username === userId)
  return {
    id: userId,
    name: account?.name ?? userId,
    persona: (account?.persona as Persona | undefined) ?? 'solo',
    language: 'vi',
    walletBalance: 5_000_000,
    txnCap: 2_000_000,
    monthlyCap: 5_000_000,
    monthlyGiftBudget: 1_500_000,
    timeOffsetDays: 0,
    toneSamples: [],
    onboarded: false,
  }
}

const profileKey = (userId: string) => ({ pk: pk.user(userId), sk: sk('PROFILE') })

// undefined for a user who signed up but hasn't opened the app yet
export const findStoredProfile = (userId: string) => getItem<StoredProfile>(profileKey(userId))

export async function getStoredProfile(userId: string): Promise<StoredProfile> {
  const stored = await getItem<StoredProfile>(profileKey(userId))
  if (stored) return stored
  const fresh = defaultProfile(userId)
  await putItem(profileKey(userId), 'PROFILE', fresh, userId)
  return fresh
}

export async function getProfile(userId: string): Promise<UserProfile> {
  const [stored, ledger] = await Promise.all([getStoredProfile(userId), listLedger(userId)])
  return deriveProfile(stored, ledger)
}

export async function updateProfile(userId: string, fields: Partial<StoredProfile>): Promise<UserProfile> {
  await getStoredProfile(userId) // creates the default profile on first write
  const { id: _id, ...rest } = fields
  await updateItem(profileKey(userId), rest)
  return getProfile(userId)
}

// ---------- recipients & occasions ----------

const userKey = (userId: string, model: Parameters<typeof sk>[0], id: string) => ({
  pk: pk.user(userId),
  sk: sk(model, id),
})

export const listRecipients = (userId: string) => queryModel<Recipient>(pk.user(userId), 'RECIPIENT')
export const recipientKey = (userId: string, id: string) => userKey(userId, 'RECIPIENT', id)
export const getRecipient = (userId: string, id: string) => getItem<Recipient>(userKey(userId, 'RECIPIENT', id))
export const putRecipient = (userId: string, r: Recipient) =>
  putItem(userKey(userId, 'RECIPIENT', r.id), 'RECIPIENT', r, userId)
export const updateRecipient = (userId: string, id: string, fields: Partial<Recipient>) =>
  updateItem<Recipient>(userKey(userId, 'RECIPIENT', id), fields)

export const listOccasions = (userId: string) => queryModel<Occasion>(pk.user(userId), 'OCCASION')
export const putOccasion = (userId: string, o: Occasion) =>
  putItem(userKey(userId, 'OCCASION', o.id), 'OCCASION', o, userId)
export const occasionKey = (userId: string, id: string) => userKey(userId, 'OCCASION', id)

// ---------- orders & cards ----------

const newestFirst = <T extends { createdAt: string }>(rows: T[]) =>
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

export const listOrders = async (userId: string) => newestFirst(await queryModel<Order>(pk.user(userId), 'ORDER'))
export const getOrder = (userId: string, id: string) => getItem<Order>(userKey(userId, 'ORDER', id))
export const orderKey = (userId: string, id: string) => userKey(userId, 'ORDER', id)
// New orders only: a second put with the same id fails instead of overwriting a paid order
export const putOrder = (userId: string, o: Order) =>
  doc.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        ...item(orderKey(userId, o.id), 'ORDER', o, userId),
        // The shop's order queue (docs/PARTNERS.md): GSI1 SHOP#<partnerId>, newest last
        ...(o.partnerId ? { gsi1pk: gsi.shop(o.partnerId), gsi1sk: o.createdAt } : {}),
      },
      ConditionExpression: 'attribute_not_exists(pk)',
    }),
  )

// Card items also carry recipientId / occasionType (not in the API Card) for the public page
export type StoredCard = Card & { recipientId?: string; occasionType?: string }
export const cardKey = (userId: string, id: string) => userKey(userId, 'CARD', id)
export const getCard = (userId: string, id: string) => getItem<StoredCard>(cardKey(userId, id))
export const putCard = (userId: string, c: StoredCard) =>
  putItem({ ...cardKey(userId, c.id), gsi1pk: gsi.slug(c.publicSlug), gsi1sk: 'CARD' }, 'CARD', c, userId)

export function toApiCard(c: StoredCard): Card {
  const { recipientId: _r, occasionType: _o, ...card } = c
  return card
}

// Public lookups: the slug index says which user owns the record
export async function findBySlug<T>(
  slug: string,
  model: 'CARD' | 'FUND',
): Promise<{ owner: string; item: T } | undefined> {
  const hit = (await queryGsi1(gsi.slug(slug))).find((i) => i.model === model)
  if (!hit?.owner) return undefined
  const raw = await getRaw(hit) // GSI items are projected ALL, but read the base item for consistency
  return raw ? { owner: hit.owner, item: strip<T>(raw) } : undefined
}

// ---------- wallet, vouchers, inbox ----------

export const listLedger = async (userId: string) =>
  newestFirst(await queryModel<LedgerEntry>(pk.user(userId), 'LEDGER'))
export const listVouchers = async (userId: string) =>
  (await queryModel<Voucher>(pk.user(userId), 'VOUCHER')).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
export const listNotifications = async (userId: string) =>
  newestFirst(await queryModel<Notification>(pk.user(userId), 'NOTIF'))
export const notificationKey = (userId: string, id: string) => userKey(userId, 'NOTIF', id)

// ---------- conversations ----------

export const listConversations = async (userId: string) =>
  (await queryModel<Conversation>(pk.user(userId), 'CONV')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
export const getConversation = (userId: string, id: string) => getItem<Conversation>(userKey(userId, 'CONV', id))
// TRACE#<conversationId>#<step, zero-padded> keeps a conversation's steps in order
export const listTraces = (userId: string, conversationId: string) =>
  queryModel<AgentTrace>(pk.user(userId), 'TRACE', conversationId)

// ---------- B2B (B4.10) ----------

export const listEmployees = async (userId: string) =>
  (await queryModel<Employee>(pk.user(userId), 'EMPLOYEE')).sort((a, b) => a.name.localeCompare(b.name, 'vi'))

// ---------- group funds ----------

export const listFunds = (userId: string) => queryModel<GroupFund>(pk.user(userId), 'FUND')
export const getFund = (userId: string, id: string) => getItem<GroupFund>(userKey(userId, 'FUND', id))
export const fundKey = (userId: string, id: string) => userKey(userId, 'FUND', id)
export const listContributions = (fundId: string) => queryModel<Contribution>(pk.fund(fundId), 'CONTRIB')
// FEED#<createdAt>#<seq>: sorted by the key, newest first
export const listFeed = async (fundId: string) => (await queryModel<GroupFeedItem>(pk.fund(fundId), 'FEED')).reverse()
