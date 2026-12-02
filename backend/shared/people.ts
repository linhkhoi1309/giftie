import type { GroupFund, Occasion, Order, Recipient } from '../../src/shared/contracts'
import { deleteItem, newId, updateItem } from './db'
import { isOpen } from './funds'
import { HttpError } from './http'
import { jobKey } from './jobs'
import { createOccasion, reminderJobId } from './reminders'
import * as repo from './repo'

// Adding a person (People "+ Thêm" sheet and the agent's save_recipient): the person, and with a birthday a yearly
// "Sinh nhật …" occasion with its reminder, so they show up on Home, the Calendar and in the Inbox right away.

export type NewPerson = Omit<Recipient, 'id' | 'memories'>

// Relationship keys the app has labels for (src/i18n people.rel.*); anything else is shown as typed
export const RELATIONSHIPS = [
  'mother',
  'father',
  'partner',
  'wife',
  'husband',
  'son',
  'daughter',
  'friend',
  'colleague',
  'boss',
  'mentor',
  'teacher',
  'client',
  'niece',
  'mother-in-law',
  'other',
] as const

// How the user most likely addresses someone when they didn't say: the title in the name ("chị Ngọc" → chị), else
// the relationship's usual term. Evals 29/11: with the term required, Nova asked for it instead of saving.
const KINSHIP: Record<string, string> = {
  mother: 'mẹ',
  father: 'ba',
  partner: 'em',
  wife: 'em',
  husband: 'anh',
  son: 'con',
  daughter: 'con',
  friend: 'bạn',
  colleague: 'bạn',
  boss: 'sếp',
  mentor: 'chị',
  teacher: 'cô',
  client: 'anh',
  niece: 'cháu',
  'mother-in-law': 'mẹ',
}
const TITLES = ['anh', 'chị', 'em', 'cô', 'chú', 'bác', 'bà', 'ông', 'dì', 'cậu', 'mợ', 'thím', 'sếp', 'thầy']

export function kinshipFor(name: string, relationship: string): string {
  const first = name.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (TITLES.includes(first) && name.trim().includes(' ')) return first
  return KINSHIP[relationship] ?? 'bạn'
}

export const birthdayOccasion = (r: Pick<Recipient, 'id' | 'name' | 'birthday'>): Occasion | undefined =>
  r.birthday
    ? {
        id: newId('o'),
        recipientId: r.id,
        type: 'birthday',
        title: `Sinh nhật ${r.name}`,
        date: r.birthday,
        recurring: true,
        reminderDaysBefore: 7,
      }
    : undefined

export async function addPerson(userId: string, fields: NewPerson, memories: string[] = []) {
  const now = new Date().toISOString()
  const recipient: Recipient = {
    ...fields,
    id: newId('r'),
    memories: memories.map((text) => ({ id: newId('m'), text, source: 'user' as const, createdAt: now })),
  }
  await repo.putRecipient(userId, recipient)
  const occasion = birthdayOccasion(recipient)
  if (occasion) await createOccasion(userId, occasion)
  return { recipient, occasion }
}

// ---------- edit and delete (Person detail) ----------

// The person's yearly birthday occasion: the one addPerson / the seed made for them
const birthdayOf = (occasions: Occasion[], id: string) =>
  occasions.find((o) => o.recipientId === id && o.type === 'birthday' && o.recurring)

async function removeOccasion(userId: string, o: Occasion) {
  await deleteItem(repo.occasionKey(userId, o.id))
  await deleteItem(jobKey(userId, reminderJobId(o.id)))
}

// After an edit: the birthday occasion follows the new date (and its reminder is re-armed), is added for a new
// birthday or removed with it, and a default "Sinh nhật <name>" title follows a new name
export async function syncBirthday(userId: string, before: Recipient, after: Recipient, now = new Date()) {
  if (before.birthday === after.birthday && before.name === after.name) return
  const existing = birthdayOf(await repo.listOccasions(userId), after.id)
  if (!after.birthday) {
    if (existing && before.birthday) await removeOccasion(userId, existing)
    return
  }
  if (!existing) {
    const fresh = birthdayOccasion(after)
    if (fresh) await createOccasion(userId, fresh, now)
    return
  }
  const title = existing.title === `Sinh nhật ${before.name}` ? `Sinh nhật ${after.name}` : existing.title
  await deleteItem(jobKey(userId, reminderJobId(existing.id))) // the old date's reminder
  await createOccasion(userId, { ...existing, date: after.birthday, title }, now)
}

// What still needs this person: an order waiting for the PIN or on its way, or a group fund that isn't finished
export function busyWith(id: string, orders: Order[], funds: GroupFund[]): 'pending_order' | 'open_fund' | undefined {
  // A failed delivery is still in progress: the user picks a new slot or a refund
  const live: Order['status'][] = ['pending_approval', 'paid', 'scheduled', 'out_for_delivery', 'failed']
  if (orders.some((o) => o.recipientId === id && live.includes(o.status))) return 'pending_order'
  if (funds.some((f) => f.recipientId === id && (isOpen(f) || f.status === 'reached' || f.status === 'deadline_missed')))
    return 'open_fund'
  return undefined
}

// Deletes a person with their occasions, reminders and memories. Past orders stay (the ledger never changes) and
// keep the person's name on them. Refused (409 person_busy) while a gift for them is still in progress.
export async function deletePerson(userId: string, id: string): Promise<void> {
  const [person, orders, funds, occasions] = await Promise.all([
    repo.getRecipient(userId, id),
    repo.listOrders(userId),
    repo.listFunds(userId),
    repo.listOccasions(userId),
  ])
  if (!person) throw new HttpError(404, 'not_found', 'No such person')
  const busy = busyWith(id, orders, funds)
  if (busy) throw new HttpError(409, 'person_busy', busy === 'open_fund' ? 'A group fund for this person is still open' : 'A gift for this person is still in progress')
  for (const o of orders.filter((o) => o.recipientId === id && !o.recipientName))
    await updateItem(repo.orderKey(userId, o.id), { recipientName: person.name })
  for (const o of occasions.filter((o) => o.recipientId === id)) await removeOccasion(userId, o)
  await deleteItem(repo.recipientKey(userId, id))
}
