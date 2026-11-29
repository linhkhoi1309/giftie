import { useTranslation } from 'react-i18next'
import type { UiBlock } from '../../shared/contracts'
import { ApprovalCard } from './ApprovalCard'
import { GroupFundCard } from '../groups/GroupFundCard'
import { CardPreview } from './CardPreview'
import { GiftOptions } from './GiftOptionCard'
import { LinkVerdictCard } from './LinkVerdictCard'
import { PriceBreakdown } from './PriceBreakdown'
import { SlotPicker } from './SlotPicker'
import { StatusCard } from './StatusCard'
import { WarningCard } from './WarningCard'

// Renders one agent `ui` block. Every kind in the contract has a component; an unknown kind (a newer backend)
// falls through to a neutral placeholder so it never breaks the chat.
export function BlockView({
  block,
  disabled,
  hideTransfer,
  onSend,
}: {
  block: UiBlock
  disabled?: boolean
  hideTransfer?: boolean // a gift is being bought in this chat: "send money with it" would only confuse
  onSend: (text: string) => void
}) {
  const { t } = useTranslation()
  switch (block.kind) {
    case 'gift_options':
      return <GiftOptions options={block.options} disabled={disabled} onSend={onSend} />
    case 'price_breakdown':
      return <PriceBreakdown lines={block.lines} total={block.total} saved={block.saved} />
    case 'card_preview':
      return <CardPreview block={block} onSend={disabled || hideTransfer ? undefined : onSend} />
    case 'slot_picker':
      return <SlotPicker slots={block.slots} disabled={disabled} onSend={onSend} />
    case 'approval':
      return <ApprovalCard block={block} />
    case 'status':
      return <StatusCard orderId={block.orderId} status={block.status} cardUrl={block.cardUrl} />
    case 'link_verdict':
      return <LinkVerdictCard url={block.url} verdict={block.verdict} reasons={block.reasons} />
    case 'group_fund':
      return <GroupFundCard block={block} />
    case 'warning':
      return <WarningCard level={block.level} title={block.title} detail={block.detail} />
    default:
      return (
        <div className="rounded-[var(--radius-card)] border border-dashed border-line bg-surface px-4 py-3 text-sm text-muted">
          {t('agent.blockSoon', { kind: (block as { kind: string }).kind })}
        </div>
      )
  }
}
