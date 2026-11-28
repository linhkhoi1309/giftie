import type { UiBlock } from '../../src/shared/contracts'
import { SLOT_PICK } from './tools'

// One-time reminders when Nova is about to end a turn without a step it should have taken (runTurn's `nudge`).
// Its held-back reply is never shown; the corrected one is. Seen live on 28/11: Nova describes products and
// prices in text instead of calling present_options, prices a physical gift without the slot picker, or answers a
// slot pick with "shall I order?" instead of the approval card.

type PriceBlock = Extract<UiBlock, { kind: 'price_breakdown' }>
export type Turn = { toolsUsed: string[]; blocks: UiBlock[] }

const NOTE = '(Note from the Giftie app, not the user:'

export function showSearchedGifts({ toolsUsed, blocks }: Turn): string | undefined {
  const shown = (kind: string) => blocks.some((b) => b.kind === kind)
  if (toolsUsed.includes('search_catalog') && !shown('gift_options') && !shown('price_breakdown') && !shown('group_fund'))
    return `${NOTE} you searched the catalog but showed no gift cards. If you are recommending products, call present_options with them now and keep your text to one short sentence without prices. If nothing fits, say so in one sentence and ask one question.)`
  // A shipping line means a physical gift: it needs the slot picker before approval
  const physical = blocks.some(
    (b) => b.kind === 'price_breakdown' && (b as PriceBlock).lines.some((l) => l.label === 'Phí giao hàng'),
  )
  if (physical && !shown('slot_picker'))
    return `${NOTE} this gift needs delivery, but no slot picker was shown. Call get_delivery_slots with the recipientId and the gift now, then ask the user to pick a time in one short sentence.)`
  return undefined
}

export const nudgesFor =
  (message: string) =>
  (turn: Turn): string | undefined => {
    const first = showSearchedGifts(turn)
    if (first) return first
    if (SLOT_PICK.test(message.trim()) && !turn.toolsUsed.includes('request_approval'))
      return `${NOTE} the user just picked a delivery slot. Call request_approval now with the chosen productIds, recipientId, this slot and the cardId if a card was written.)`
    return undefined
  }
