import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiFailure, api } from '../../lib/api'
import { formatVnd, formatVndShort } from '../../lib/format'
import type { UserProfile } from '../../shared/contracts'
import { PIN_LENGTH, PinField } from './PinField'
import { Sheet } from './Sheet'

export type LimitField = 'txnCap' | 'monthlyCap' | 'monthlyGiftBudget'

const PRESETS: Record<LimitField, number[]> = {
  txnCap: [500_000, 1_000_000, 2_000_000, 5_000_000],
  monthlyCap: [2_000_000, 3_000_000, 5_000_000, 10_000_000],
  monthlyGiftBudget: [500_000, 1_000_000, 1_500_000, 3_000_000],
}

// Change a limit. Raising a payment cap needs the PIN, like moving money: an over-cap warning's "Change limit" link
// must not become a one-tap way around the cap. Lowering a cap, or the gift budget (planning only), doesn't.
export function LimitSheet(props: { field: LimitField | null; onClose: () => void; me: UserProfile }) {
  return props.field ? <Limit {...props} field={props.field} /> : null
}

function Limit({ field, onClose, me }: { field: LimitField; onClose: () => void; me: UserProfile }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const current = me[field]
  const [value, setValue] = useState(current)
  const [pin, setPin] = useState('')
  const needsPin = field !== 'monthlyGiftBudget' && value > current

  const save = useMutation({
    mutationFn: () => api('PATCH /me', { body: { [field]: value, ...(needsPin ? { pin } : {}) } }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(['me'], fresh)
      void queryClient.invalidateQueries({ queryKey: ['insights'] })
      onClose()
    },
    onError: () => setPin(''),
  })
  const errorCode = save.error instanceof ApiFailure ? save.error.body.error : save.error ? 'unknown' : null
  const valid = value >= 100_000 && value !== current && (!needsPin || pin.length === PIN_LENGTH)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (valid && !save.isPending) save.mutate()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={t(`settings.limit.${field}`)}
      footer={
        <button
          type="submit"
          form="limit-form"
          disabled={!valid || save.isPending}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
        >
          {save.isPending ? t('studio.saving') : t('settings.limitSave', { amount: formatVnd(value) })}
        </button>
      }
    >
      <form id="limit-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t(`settings.limitHelp.${field}`)}</p>
        <p className="text-sm">
          {t('settings.limitCurrent')}: <span className="font-semibold">{formatVnd(current)}</span>
        </p>
        <div className="grid grid-cols-4 gap-2">
          {PRESETS[field].map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={value === p}
              onClick={() => setValue(p)}
              className={`min-h-10 rounded-full border text-sm font-semibold ${
                value === p ? 'border-brand bg-brand text-white' : 'border-line'
              }`}
            >
              {formatVndShort(p)}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('settings.limitCustom')}
          <input
            type="number"
            inputMode="numeric"
            min={100_000}
            step={50_000}
            value={value}
            onChange={(e) => setValue(Number(e.target.value))}
            className="h-11 rounded-xl border border-line px-3 text-base font-normal tabular-nums"
          />
        </label>
        {needsPin && (
          <PinField
            label={t('settings.limitPin')}
            value={pin}
            onChange={(v) => {
              setPin(v)
              if (save.isError) save.reset()
            }}
            error={errorCode && t(`confirm.error.${errorCode}`, { defaultValue: t('confirm.error.unknown') })}
          />
        )}
        {!needsPin && errorCode && (
          <p role="alert" className="text-sm text-danger">
            {t('confirm.error.unknown')}
          </p>
        )}
      </form>
    </Sheet>
  )
}
