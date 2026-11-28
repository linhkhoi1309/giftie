import { daysBetween, nextOccurrence } from '../../src/lib/dates'
import type { Occasion } from '../../src/shared/contracts'
import { getItem } from '../shared/db'
import * as repo from '../shared/repo'
import * as v from '../shared/validate'
import type { ChatContext } from './prompt'

// The chat context a deep link brings (PLAN.md §4.1): the person, occasion or group fund the chat was opened from,
// read from the user's own partition and put into the system prompt
export async function loadContext(
  userId: string,
  today: string,
  c: Record<string, unknown> | undefined,
): Promise<ChatContext> {
  if (!c) return {}
  const recipientId = v.optStr(c.recipientId, 'context.recipientId', 60)
  const occasionId = v.optStr(c.occasionId, 'context.occasionId', 60)
  const fundId = v.optStr(c.fundId, 'context.fundId', 60)
  const [occasion, fund] = await Promise.all([
    occasionId ? getItem<Occasion>(repo.occasionKey(userId, occasionId)) : undefined,
    fundId ? repo.getFund(userId, fundId) : undefined,
  ])
  const rid = recipientId ?? occasion?.recipientId ?? fund?.recipientId
  const recipient = rid ? await repo.getRecipient(userId, rid) : undefined
  const nextDate = occasion && nextOccurrence(occasion.date, today, occasion.recurring)
  return {
    recipient,
    occasion: occasion && { ...occasion, nextDate, daysLeft: daysBetween(today, nextDate!) },
    fund,
  }
}
