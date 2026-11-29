import type { Occasion, Recipient } from '../../src/shared/contracts'
import { newId } from './db'
import { createOccasion } from './reminders'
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
