import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatVnd, formatVndShort } from '../../lib/format'
import { Sheet } from './Sheet'

const CHIPS = [200_000, 500_000, 1_000_000, 2_000_000]
const MIN = 10_000
const MAX = 20_000_000

// Card + money transfer (PLAN.md §4.9, K4.7): pick an amount to send with the card. The amount goes to the agent as
// a chat message; it calls request_transfer_approval, and the approval card + PIN take it from there.
export function TransferSheet({
  open,
  onClose,
  recipientName,
  onSend,
}: {
  open: boolean
  onClose: () => void
  recipientName: string
  onSend: (amount: number) => void
}) {
  const { t } = useTranslation()
  const [amount, setAmount] = useState(500_000)
  const valid = amount >= MIN && amount <= MAX

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('transfer.title', { name: recipientName })}
      footer={
        <button
          type="button"
          disabled={!valid}
          onClick={() => {
            onSend(amount)
            onClose()
          }}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-50 disabled:shadow-none"
        >
          {t('transfer.send', { amount: formatVnd(amount) })}
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t('transfer.hint')}</p>
        <div className="grid grid-cols-4 gap-2">
          {CHIPS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={amount === c}
              onClick={() => setAmount(c)}
              className={`min-h-10 rounded-full border text-sm font-semibold ${
                amount === c ? 'border-brand bg-brand text-white' : 'border-line text-ink'
              }`}
            >
              {formatVndShort(c)}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{t('transfer.other')}</span>
          <input
            type="number"
            inputMode="numeric"
            min={MIN}
            max={MAX}
            step={10_000}
            value={amount || ''}
            onChange={(e) => setAmount(Math.round(Number(e.target.value) || 0))}
            className="h-11 rounded-xl border border-line bg-surface px-3 tabular-nums"
          />
          {!valid && (
            <span className="text-xs text-danger">
              {t('transfer.range', { min: formatVnd(MIN), max: formatVnd(MAX) })}
            </span>
          )}
        </label>
      </div>
    </Sheet>
  )
}
