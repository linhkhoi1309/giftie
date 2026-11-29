import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import { features } from '../../features'
import { formatVnd } from '../../lib/format'
import { useMe, useRecipients } from '../../lib/queries'
import type { CardStyle, UiBlock } from '../../shared/contracts'
import { CardRenderer } from '../card/CardRenderer'
import { CardStudio } from '../sheets/CardStudio'
import { TransferSheet } from '../sheets/TransferSheet'

type CardPreviewBlock = Extract<UiBlock, { kind: 'card_preview' }>

// Small card in the chat (DESIGN.md §4.3): Edit opens the Card studio, "Pick another" cycles the agent's options.
// Changes are saved to the card (PATCH /cards/:id), so the approval and the public link use the latest version.
// "💸 Send money with it" (K4.7) asks the agent for a card + money transfer to the card's recipient.
export function CardPreview({ block, onSend }: { block: CardPreviewBlock; onSend?: (text: string) => void }) {
  const { t } = useTranslation()
  const me = useMe()
  const recipients = useRecipients()
  const recipientName = recipients.data?.find((r) => r.id === block.recipientId)?.name
  const [transferOpen, setTransferOpen] = useState(false)
  const canTransfer = features.cardTransfer && !!onSend && !!recipientName
  const [card, setCard] = useState<{ templateId: string; message: string; style: CardStyle }>({
    templateId: block.templateId,
    message: block.message,
    style: block.style,
  })
  const [studioOpen, setStudioOpen] = useState(false)
  const options = block.options ?? []

  function pickAnother() {
    const current = options.findIndex((o) => o.message === card.message)
    const next = options[(current + 1) % options.length]
    const updated = { ...card, message: next.message, style: next.style }
    setCard(updated)
    void api('PATCH /cards/:id', { params: { id: block.cardId }, body: updated }).catch(() => {})
  }

  return (
    <div className="flex max-w-[260px] flex-col gap-2">
      <button
        type="button"
        onClick={() => setStudioOpen(true)}
        aria-label={t('card.edit')}
        className="overflow-hidden rounded-xl shadow-card"
      >
        <CardRenderer
          templateId={card.templateId}
          message={card.message}
          style={card.style}
          fromNames={me.data ? [me.data.name] : []}
        />
      </button>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setStudioOpen(true)}
          className="min-h-9 flex-1 rounded-full bg-brand px-3 text-sm font-semibold text-white"
        >
          ✏️ {t('card.edit')}
        </button>
        {options.length > 1 && (
          <button
            type="button"
            onClick={pickAnother}
            className="min-h-9 flex-1 rounded-full border border-brand/30 bg-surface px-3 text-sm font-semibold text-brand"
          >
            🔄 {t('card.another')}
          </button>
        )}
      </div>
      {canTransfer && (
        <button
          type="button"
          onClick={() => setTransferOpen(true)}
          className="min-h-9 rounded-full border border-brand/30 bg-surface px-3 text-sm font-semibold text-brand"
        >
          💸 {t('transfer.button')}
        </button>
      )}
      {canTransfer && (
        <TransferSheet
          open={transferOpen}
          onClose={() => setTransferOpen(false)}
          recipientName={recipientName ?? ''}
          onSend={(amount) => onSend?.(t('transfer.message', { amount: formatVnd(amount), name: recipientName }))}
        />
      )}
      <CardStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        title={block.title ?? t('card.studioTitle')}
        initial={{ ...card, options }}
        cardId={block.cardId}
        recipientId={block.recipientId}
        occasionType={block.occasionType}
        onUse={(c) => setCard({ templateId: c.templateId, message: c.message, style: c.style })}
      />
    </div>
  )
}
