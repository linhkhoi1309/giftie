import { useTranslation } from 'react-i18next'

// Quick replies under the latest agent turn (max 3); tapping sends the text as the next message.
export function SuggestionChips({ suggestions, disabled, onSend }: { suggestions: string[]; disabled?: boolean; onSend: (text: string) => void }) {
  if (!suggestions.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {suggestions.slice(0, 3).map((s) => (
        <button
          key={s}
          type="button"
          disabled={disabled}
          onClick={() => onSend(s)}
          className="min-h-9 rounded-full border border-brand/30 bg-surface px-3.5 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft disabled:opacity-50"
        >
          {s}
        </button>
      ))}
    </div>
  )
}

// The record the chat is about (recipient, occasion or fund), attached from a "Plan gift" deep link.
export function ContextChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex h-8 items-center gap-1 rounded-full bg-brand-soft pr-1 pl-3 text-sm font-medium text-brand">
      📎 {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('agent.removeContext', { label })}
        className="grid size-7 place-items-center rounded-full hover:bg-brand/10"
      >
        ×
      </button>
    </span>
  )
}
