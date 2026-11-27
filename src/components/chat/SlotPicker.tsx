import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatShortDate } from '../../lib/dates'
import { formatVndShort } from '../../lib/format'
import type { DeliverySlot } from '../../shared/contracts'

// Delivery date + time slots (DESIGN.md §4.3). Picking one sends it to the agent as the next message, which
// then calls request_approval with that slot.
export function SlotPicker({
  slots,
  disabled,
  onSend,
}: {
  slots: DeliverySlot[]
  disabled?: boolean
  onSend: (text: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [picked, setPicked] = useState<string | null>(null)
  const dates = [...new Set(slots.map((s) => s.date))]

  function pick(s: DeliverySlot) {
    setPicked(s.slotId)
    onSend(t('slots.message', { when: formatShortDate(s.date, i18n.language, true), from: s.from, to: s.to }))
  }

  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
      <h3 className="text-sm font-semibold">🚚 {t('slots.title')}</h3>
      {dates.map((date) => (
        <div key={date} className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted uppercase">{formatShortDate(date, i18n.language, true)}</p>
          <div className="grid grid-cols-3 gap-2">
            {slots
              .filter((s) => s.date === date)
              .map((s) => (
                <button
                  key={s.slotId}
                  type="button"
                  disabled={disabled || picked !== null}
                  aria-pressed={picked === s.slotId}
                  onClick={() => pick(s)}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-sm font-medium disabled:cursor-default ${
                    picked === s.slotId
                      ? 'border-brand bg-brand text-white'
                      : 'border-line text-ink enabled:hover:border-brand/40 disabled:opacity-50'
                  }`}
                >
                  <span className="tabular-nums">
                    {s.from}–{s.to}
                  </span>
                  <span className={`text-[11px] ${picked === s.slotId ? 'text-white/80' : 'text-muted'}`}>
                    {s.fee ? `+${formatVndShort(s.fee)}` : t('slots.free')}
                  </span>
                </button>
              ))}
          </div>
        </div>
      ))}
    </section>
  )
}
