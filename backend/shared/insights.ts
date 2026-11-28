import type { BudgetInsight, Occasion, Order, Recipient, UserProfile } from '../../src/shared/contracts'
import { daysBetween, nextOccurrence } from '../../src/lib/dates'

// Budget insight (PLAN.md §6, B4.4), shared by GET /insights/budget (Home widget) and the agent's
// get_budget_insight tool: occasions in the next 30 days × what a gift for that person typically costs, against
// the user's monthly gift budget.

export const WINDOW_DAYS = 30

// When there's no history: a sensible gift for the relationship
const DEFAULT_SPEND: Record<string, number> = {
  mother: 500_000,
  father: 500_000,
  wife: 800_000,
  husband: 800_000,
  partner: 600_000,
  boss: 500_000,
  client: 600_000,
  mentor: 400_000,
  teacher: 400_000,
  colleague: 300_000,
  friend: 300_000,
  sibling: 400_000,
  child: 400_000,
}
const FALLBACK_SPEND = 400_000

const paidGift = (o: Order) => o.status !== 'cancelled' && o.status !== 'pending_approval' && o.type !== 'group'
const avg = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) / xs.length / 10_000) * 10_000

// What the user usually spends on this person: the occasion's own estimate, else their past gifts to them, else
// past gifts to people with the same relationship, else the default for the relationship
export function estimateFor(
  o: Occasion & { typicalSpend?: number },
  recipient: Recipient | undefined,
  recipients: Recipient[],
  orders: Order[],
): number {
  if (o.typicalSpend) return o.typicalSpend
  if (o.type === 'tet') return 1_000_000 // lì xì and gift baskets for the whole family
  const gifts = orders.filter(paidGift)
  const theirs = gifts.filter((g) => recipient && g.recipientId === recipient.id).map((g) => g.total)
  if (theirs.length) return avg(theirs)
  const sameRel = new Set(recipients.filter((r) => recipient && r.relationship === recipient.relationship).map((r) => r.id))
  const similar = gifts.filter((g) => g.recipientId && sameRel.has(g.recipientId)).map((g) => g.total)
  if (similar.length) return avg(similar)
  return DEFAULT_SPEND[recipient?.relationship ?? ''] ?? FALLBACK_SPEND
}

export function budgetInsight(
  profile: Pick<UserProfile, 'today' | 'monthlyGiftBudget' | 'monthSpent'>,
  occasions: (Occasion & { typicalSpend?: number })[],
  recipients: Recipient[],
  orders: Order[],
): BudgetInsight {
  const upcoming = occasions
    .map((o) => ({ o, date: nextOccurrence(o.date, profile.today, o.recurring) }))
    .filter(({ date }) => {
      const left = daysBetween(profile.today, date)
      return left >= 0 && left <= WINDOW_DAYS
    })
    // Already bought for: a gift to that person paid in the last few weeks doesn't need budgeting again
    .filter(({ o, date }) => {
      if (!o.recipientId) return true
      return !orders.some(
        (g) =>
          paidGift(g) &&
          g.recipientId === o.recipientId &&
          daysBetween(g.createdAt.slice(0, 10), date) >= 0 &&
          daysBetween(g.createdAt.slice(0, 10), date) <= WINDOW_DAYS,
      )
    })
    .map(({ o, date }) => ({
      occasionId: o.id,
      title: o.title,
      date,
      estimate: estimateFor(o, recipients.find((r) => r.id === o.recipientId), recipients, orders),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const heaviest = [...upcoming].sort((a, b) => b.estimate - a.estimate)[0]
  return {
    windowDays: WINDOW_DAYS,
    budget: profile.monthlyGiftBudget,
    spent: profile.monthSpent,
    projected: upcoming.reduce((s, o) => s + o.estimate, 0),
    occasions: upcoming,
    heaviest: heaviest && { title: heaviest.title, date: heaviest.date, estimate: heaviest.estimate },
  }
}
