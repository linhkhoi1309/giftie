import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'

// Data for the shop partner portal and the admin's shop management (docs/PARTNERS.md). Every mutation refreshes
// the lists it can change, so the pages stay in step without manual refetches.

export const usePartnerMe = (enabled = true) =>
  useQuery({ queryKey: ['partner', 'me'], queryFn: () => api('GET /partner/me'), enabled })
export const usePartnerOrders = () =>
  // Every 15 s, also in a background tab: a new order must be noticed within its 30-minute acceptance window
  useQuery({
    queryKey: ['partner', 'orders'],
    queryFn: () => api('GET /partner/orders'),
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
  })
export const usePartnerProducts = () => useQuery({ queryKey: ['partner', 'products'], queryFn: () => api('GET /partner/products') })
export const usePartnerVouchers = () => useQuery({ queryKey: ['partner', 'vouchers'], queryFn: () => api('GET /partner/vouchers') })
export const usePartnerRedemptions = () =>
  useQuery({ queryKey: ['partner', 'redemptions'], queryFn: () => api('GET /partner/redemptions') })
export const usePartnerSettings = () => useQuery({ queryKey: ['partner', 'settings'], queryFn: () => api('GET /partner/settings') })
export const usePartnerPayouts = () => useQuery({ queryKey: ['partner', 'payouts'], queryFn: () => api('GET /partner/payouts') })
export const usePartnerMembers = () => useQuery({ queryKey: ['partner', 'members'], queryFn: () => api('GET /partner/members') })

export const useAdminPartners = () => useQuery({ queryKey: ['admin', 'partners'], queryFn: () => api('GET /admin/partners') })
export const useAdminReview = (enabled = true) =>
  useQuery({ queryKey: ['admin', 'review'], queryFn: () => api('GET /admin/review'), enabled })
export const useAdminVouchers = () => useQuery({ queryKey: ['admin', 'vouchers'], queryFn: () => api('GET /admin/vouchers') })
export const useAdminDisputes = (enabled = true) =>
  useQuery({ queryKey: ['admin', 'disputes'], queryFn: () => api('GET /admin/disputes'), enabled })
export const useAdminAudit = () => useQuery({ queryKey: ['admin', 'audit'], queryFn: () => api('GET /admin/audit') })

// A mutation that refreshes the partner or admin data afterwards
export function useAct<T, A>(fn: (args: A) => Promise<T>, scope: 'partner' | 'admin') {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [scope] })
      if (scope === 'admin') void qc.invalidateQueries({ queryKey: ['admin', 'overview'] })
    },
  })
}

// Orders waiting for this shop to accept, most urgent first (the portal's new-order alert and Orders badge)
export function useWaitingOrders() {
  const orders = usePartnerOrders()
  const waiting = (orders.data ?? [])
    .filter((o) => o.status === 'paid' && o.autoFulfil === false)
    .sort((a, b) => (a.acceptBy ?? '').localeCompare(b.acceptBy ?? ''))
  return { waiting, loaded: orders.isSuccess }
}
