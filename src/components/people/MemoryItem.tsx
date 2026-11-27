import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForgetMemory } from '../../lib/useForgetMemory'
import type { Memory } from '../../shared/contracts'

// One remembered fact, with where it came from and a two-step delete (DESIGN.md §4.7: "the user knows what the
// agent remembers and can delete it"). Used on PersonDetail and the privacy screen.
export function MemoryItem({ memory, recipientId }: { memory: Memory; recipientId: string }) {
  const { t } = useTranslation()
  const forget = useForgetMemory()
  const [confirming, setConfirming] = useState(false)

  return (
    <li className="flex items-start gap-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block">{memory.text}</span>
        <span className="mt-0.5 block text-xs text-muted">
          {memory.source === 'agent' ? (
            <span className="font-medium text-brand">✨ {t('people.learnedFromChat')}</span>
          ) : (
            t('people.addedByYou')
          )}
        </span>
      </span>
      {confirming ? (
        <span className="flex shrink-0 gap-1">
          <button
            type="button"
            onClick={() => forget.mutate({ recipientId, memoryId: memory.id })}
            disabled={forget.isPending}
            className="h-8 rounded-full bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            {t('privacy.delete')}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="h-8 rounded-full border border-line px-2.5 text-xs font-semibold"
          >
            {t('settings.cancel')}
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          aria-label={t('privacy.deleteMemory', { text: memory.text })}
          className="grid size-8 shrink-0 place-items-center rounded-full text-lg leading-none text-muted hover:bg-canvas hover:text-danger"
        >
          ×
        </button>
      )}
    </li>
  )
}
