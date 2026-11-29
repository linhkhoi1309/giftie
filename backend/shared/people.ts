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
