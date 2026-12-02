import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiFailure, api } from '../../lib/api'
import { formatVnd, formatVndShort } from '../../lib/format'
import type { UserProfile } from '../../shared/contracts'
import { PIN_LENGTH, PinField } from './PinField'
import { Sheet } from './Sheet'

const PRESETS = [100_000, 200_000, 500_000, 1_000_000, 2_000_000]
const MIN = 10_000
const MAX = 2_000_000
const MAX_BALANCE = 20_000_000

// Demo top-up: an amount and the PIN, like any money movement; the server credits the demo wallet and caps it
export function TopUpSheet({ open, onClose, me }: { open: boolean; onClose: () => void; me: UserProfile }) {
  return open ? <TopUp onClose={onClose} me={me} /> : null
}

function TopUp({ onClose, me }: { onClose: () => void; me: UserProfile }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const room = Math.max(0, MAX_BALANCE - me.walletBalance)
  const [amount, setAmount] = useState(Math.min(500_000, room - (room % 10_000)))
  const [pin, setPin] = useState('')

  const topUp = useMutation({
    mutationFn: () => api('POST /wallet/topup', { body: { amount, pin } }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(['me'], fresh)
      void queryClient.invalidateQueries({ queryKey: ['ledger'] })
      onClose()
    },
    onError: () => setPin(''),
  })
  const errorCode = topUp.error instanceof ApiFailure ? topUp.error.body.error : topUp.error ? 'unknown' : null
  const inRange = Number.isInteger(amount) && amount >= MIN && amount <= Math.min(MAX, room) && amount % 10_000 === 0
  const valid = inRange && pin.length === PIN_LENGTH

  function submit(e: FormEvent) {
    e.preventDefault()
    if (valid && !topUp.isPending) topUp.mutate()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('wallet.topUp.title')}
      footer={
        <button
          type="submit"
          form="topup-form"
          disabled={!valid || topUp.isPending}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
        >
          {topUp.isPending ? '…' : t('wallet.topUp.confirm', { amount: formatVnd(amount || 0) })}
        </button>
      }
    >
      <form id="topup-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t('wallet.topUp.help', { max: formatVnd(MAX), cap: formatVnd(MAX_BALANCE) })}</p>
        <p className="text-sm">
          {t('wallet.balance')}: <span className="font-semibold tabular-nums">{formatVnd(me.walletBalance)}</span>
        </p>
        {room < MIN ? (
          <p role="alert" className="text-sm text-danger">
            {t('confirm.error.balance_cap')}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {PRESETS.filter((p) => p <= room).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={amount === p}
                  onClick={() => setAmount(p)}
                  className={`min-h-10 rounded-full border text-sm font-semibold ${
                    amount === p ? 'border-brand bg-brand text-white' : 'border-line'
                  }`}
                >
                  {formatVndShort(p)}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('wallet.topUp.custom')}
              <input
                type="number"
                inputMode="numeric"
                min={MIN}
                max={Math.min(MAX, room)}
                step={10_000}
                value={amount || ''}
                onChange={(e) => setAmount(Math.round(Number(e.target.value)))}
                className="h-11 rounded-xl border border-line px-3 text-base font-normal tabular-nums"
              />
            </label>
            {!inRange && amount > 0 && (
              <p className="text-xs text-danger">
                {t('wallet.topUp.range', { min: formatVnd(MIN), max: formatVnd(Math.min(MAX, room)) })}
              </p>
            )}
            <PinField
              label={t('wallet.topUp.pin')}
              value={pin}
              onChange={(v) => {
                setPin(v)
                if (topUp.isError) topUp.reset()
              }}
              error={errorCode && t(`confirm.error.${errorCode}`, { defaultValue: t('confirm.error.unknown') })}
            />
          </>
        )}
      </form>
    </Sheet>
  )
}
