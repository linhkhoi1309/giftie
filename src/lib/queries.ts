import { useQuery } from '@tanstack/react-query'
import type { Occasion, OccasionType, FundStatus } from '../shared/contracts'
import { api } from './api'
import { daysBetween, nextOccurrence } from './dates'

// React Query hooks for screen data. Keys match the route so invalidation stays obvious.
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api('GET /me') })
export const useRecipients = () => useQuery({ queryKey: ['recipients'], queryFn: () => api('GET /recipients') })
export const useRecipient = (id: string) =>
  useQuery({
    queryKey: ['recipients', id],
    queryFn: () => api('GET /recipients/:id', { params: { id } }),
    enabled: !!id,
  })
export const useOrder = (id: string) =>
  useQuery({ queryKey: ['orders', id], queryFn: () => api('GET /orders/:id', { params: { id } }), enabled: !!id })
export const useOrders = () => useQuery({ queryKey: ['orders'], queryFn: () => api('GET /orders') })
export const useLedger = () => useQuery({ queryKey: ['ledger'], queryFn: () => api('GET /ledger') })
export const useVouchers = () => useQuery({ queryKey: ['vouchers'], queryFn: () => api('GET /vouchers') })
export const useFunds = () => useQuery({ queryKey: ['funds'], queryFn: () => api('GET /funds') })
// While a fund is collecting (teammates paying, simulate running, auto-buy pending) the detail polls, so the
// progress bar and feed move live without websockets.
const LIVE: FundStatus[] = ['collecting', 'reached', 'extended']
export const useFund = (id: string) =>
  useQuery({
    queryKey: ['funds', id],
    queryFn: () => api('GET /funds/:id', { params: { id } }),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && LIVE.includes(q.state.data.fund.status) ? 1500 : false),
  })
// Polled so the bell badge picks up reminders and delivery updates without a reload
export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: () => api('GET /notifications'), refetchInterval: 30_000 })
export const useBudgetInsight = () => useQuery({ queryKey: ['insights', 'budget'], queryFn: () => api('GET /insights/budget') })
export const useOccasions = () => useQuery({ queryKey: ['occasions'], queryFn: () => api('GET /occasions') })

export const occasionIcon: Record<OccasionType, string> = {
  birthday: '🎂',
  anniversary: '💞',
  women_day: '💐',
  teacher_day: '🎓',
  tet: '🧧',
  wedding: '💍',
  farewell: '👋',
  thank_you: '🙏',
  other: '🎁',
}

export interface UpcomingOccasion extends Occasion {
  nextDate: string
  daysLeft: number
}

// Occasions with their next date on or after `today`, soonest first.
export function upcoming(occasions: Occasion[], today: string): UpcomingOccasion[] {
  return occasions
    .map((o) => {
      const nextDate = nextOccurrence(o.date, today, o.recurring)
      return { ...o, nextDate, daysLeft: daysBetween(today, nextDate) }
    })
    .filter((o) => o.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft)
}

// Deep link that opens the Agent with this person (and occasion) attached as context (DESIGN.md §3).
export function planGiftLink(recipient: { id: string; name: string }, occasion?: { id: string; title: string }, message?: string) {
  const p = new URLSearchParams({ recipientId: recipient.id, label: recipient.name })
  if (occasion) p.set('occasionId', occasion.id)
  if (message) p.set('q', message)
  return `/agent?${p}`
}
