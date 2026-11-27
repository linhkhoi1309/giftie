import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiFailure, api } from '../../lib/api'
import { formatVnd } from '../../lib/format'
import type { GroupFund } from '../../shared/contracts'
import { PIN_LENGTH, PinField } from '../sheets/PinField'
import { Sheet } from '../sheets/Sheet'

// Pre-approval (PLAN.md §4.2): the organizer approves the gift plan and the most Giftie may spend with a PIN, once.
// At 100% the backend buys within that limit with no further question; above it, it asks again.
export function ApproveFundSheet(props: { open: boolean; onClose: () => void; fund: GroupFund }) {
  return props.open ? <Approve {...props} /> : null
}

function Approve({ onClose, fund }: { open: boolean; onClose: () => void; fund: GroupFund }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [pin, setPin] = useState('')
  const planTotal = fund.giftPlan.items.reduce((sum, i) => sum + i.price * i.quantity, 0)
  // Room for small price changes, never above what the group collects
  const maxPrice = Math.min(fund.targetAmount, Math.ceil((planTotal * 1.05) / 10_000) * 10_000)

  const approve = useMutation({
    mutationFn: () => api('POST /funds/:id/approve', { params: { id: fund.id }, body: { pin, approvedMaxPrice: maxPrice } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['funds'] })
      onClose()
    },
    onError: () => setPin(''),
  })
  const errorCode = approve.error instanceof ApiFailure ? approve.error.body.error : approve.error ? 'unknown' : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (pin.length === PIN_LENGTH && !approve.isPending) approve.mutate()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('groups.approveTitle')}
      footer={
        <button
          type="submit"
          form="approve-fund"
          disabled={pin.length !== PIN_LENGTH || approve.isPending}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
        >
          {approve.isPending ? t('confirm.paying') : t('groups.approveButton')}
        </button>
      }
    >
      <form id="approve-fund" onSubmit={submit} className="flex flex-col gap-4">
        <p className="font-semibold">{fund.title}</p>
        <ul className="flex flex-col gap-1.5 rounded-xl bg-canvas p-3 text-sm">
          {fund.giftPlan.items.map((i) => (
            <li key={i.productId} className="flex justify-between gap-3">
              <span>🎁 {i.name}</span>
              <span className="shrink-0 tabular-nums">{formatVnd(i.price)}</span>
            </li>
          ))}
          <li className="mt-1 flex justify-between border-t border-line pt-2 font-semibold">
            <span>{t('groups.target')}</span>
            <span className="tabular-nums">{formatVnd(fund.targetAmount)}</span>
          </li>
        </ul>
        <p className="rounded-xl bg-brand-soft px-3 py-2.5 text-sm">
          {t('groups.approveExplain', { max: formatVnd(maxPrice) })}
        </p>
        <PinField
          label={t('groups.approvePin')}
          value={pin}
          onChange={(v) => {
            setPin(v)
            if (approve.isError) approve.reset()
          }}
          error={errorCode && t(`confirm.error.${errorCode}`, { defaultValue: t('confirm.error.unknown') })}
        />
      </form>
    </Sheet>
  )
}
