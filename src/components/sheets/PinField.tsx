import { useId, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { useIsDemoAccount } from '../../lib/auth'
import demo from '../../shared/demo-accounts.json'


export const PIN_LENGTH = 6

// Six PIN boxes over one hidden numeric input (one tap opens the number pad), the error line and the demo-PIN hint.
// Used wherever money moves or is pre-approved: ConfirmSheet, fund pre-approval.
export function PinField({
  label,
  value,
  onChange,
  error,
  ref,
  demoHint = true,
}: {
  label: string
  value: string
  onChange: (pin: string) => void
  error?: string | null
  ref?: Ref<HTMLInputElement>
  demoHint?: boolean // off while choosing a new PIN
}) {
  const { t } = useTranslation()
  const inputId = useId()
  const isDemo = useIsDemoAccount()
  return (
    <div className="flex flex-col items-center gap-2 pt-1">
      <label htmlFor={inputId} className="text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <div className="flex gap-2" aria-hidden>
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <span
              key={i}
              className={`grid size-11 place-items-center rounded-xl border text-xl ${
                i === value.length ? 'border-brand' : 'border-line'
              }`}
            >
              {i < value.length ? '•' : ''}
            </span>
          ))}
        </div>
        <input
          ref={ref}
          id={inputId}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={PIN_LENGTH}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
          className="absolute inset-0 opacity-0"
        />
      </div>
      {error && (
        <p role="alert" className="text-center text-sm text-danger">
          {error}
        </p>
      )}
      {isDemo && demoHint && <p className="text-xs text-muted">{t('confirm.demoPin', { pin: demo.pin })}</p>}
    </div>
  )
}
