import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiFailure, api } from '../../lib/api'
import type { UserProfile } from '../../shared/contracts'
import { PIN_LENGTH, PinField } from './PinField'

type Step = 'current' | 'new' | 'repeat'

// Create the payment PIN (onboarding) or change it (Settings): current PIN when changing, then the new one twice.
// Each box set moves on by itself at the 6th digit. The server stores only a salted hash (backend/shared/pin.ts).
export function PinSetup({ change = false, onDone }: { change?: boolean; onDone: (me: UserProfile) => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>(change ? 'current' : 'new')
  const [current, setCurrent] = useState('')
  const [pin, setPin] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (body: { pin: string; currentPin?: string }) => api('POST /me/pin', { body }),
    onSuccess: (me) => {
      queryClient.setQueryData(['me'], me)
      onDone(me)
    },
    onError: (err) => {
      const code = err instanceof ApiFailure ? err.body.error : 'unknown'
      setError(t(`confirm.error.${code}`, { defaultValue: t('pin.error') }))
      // A wrong current PIN: ask for it again; anything else: start the new PIN over
      setCurrent('')
      setPin('')
      setRepeat('')
      setStep(code === 'wrong_pin' || code === 'pin_locked' ? 'current' : change ? 'current' : 'new')
    },
  })

  function onCurrent(v: string) {
    setCurrent(v)
    setError(null)
    if (v.length === PIN_LENGTH) setStep('new')
  }

  function onNew(v: string) {
    setPin(v)
    setError(null)
    if (v.length !== PIN_LENGTH) return
    if (/^(\d)\1{5}$/.test(v) || '0123456789'.includes(v) || '9876543210'.includes(v)) {
      setError(t('pin.tooEasy'))
      setPin('')
      return
    }
    setStep('repeat')
  }

  function onRepeat(v: string) {
    setRepeat(v)
    setError(null)
    if (v.length !== PIN_LENGTH) return
    if (v !== pin) {
      setError(t('pin.mismatch'))
      setPin('')
      setRepeat('')
      setStep('new')
      return
    }
    save.mutate({ pin, ...(change ? { currentPin: current } : {}) })
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {step === 'current' && <PinField key="current" label={t('pin.current')} value={current} onChange={onCurrent} error={error} />}
      {step === 'new' && <PinField key="new" label={t('pin.new')} value={pin} onChange={onNew} error={error} demoHint={false} />}
      {step === 'repeat' && (
        <PinField key="repeat" label={t('pin.repeat')} value={repeat} onChange={onRepeat} error={error} demoHint={false} />
      )}
      {save.isPending && <p className="text-sm text-muted">{t('pin.saving')}</p>}
      <p className="max-w-xs text-center text-xs text-muted">{t('pin.help')}</p>
    </div>
  )
}
