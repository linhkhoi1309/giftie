import type { UiBlock } from '../../src/shared/contracts'
import { fold } from './catalog'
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

// "Cả nhóm muốn góp tiền…", "the team wants to chip in": a group gift, paid through a fund, never a slot + approval
export const GROUP_GIFT = /\b(gop|gop tien|gop quy|ca nhom|ca team|nhom gom|chip in|group gift)\b/

const FUND_TOOLS = ['create_group_fund', 'get_group_fund']
const SOLO_CHECKOUT = ['optimize_vouchers', 'get_delivery_slots', 'request_approval']

export const nudgesFor =
  (message: string) =>
  (turn: Turn): string | undefined => {
    if (GROUP_GIFT.test(fold(message))) {
      // Seen in eval new-group-fund: Nova asked "who's in the group?" before showing any gift
      if (!turn.toolsUsed.length)
        return `${NOTE} this is a group gift. Show gift ideas first: call search_catalog with the group's total budget, then present_options. Ask who is chipping in only after they pick a gift.)`
      if (turn.toolsUsed.some((t) => FUND_TOOLS.includes(t))) return undefined
      // A group gift has no price card, slot picker or approval card: the fund prices and buys it
      if (turn.toolsUsed.some((t) => SOLO_CHECKOUT.includes(t)))
        return `${NOTE} this is a group gift: don't price it, pick a slot or ask for approval. Once the gift and the members are known, call create_group_fund; otherwise ask for what's missing in one short question.)`
      if (!turn.toolsUsed.includes('search_catalog')) return undefined
    }
    const first = showSearchedGifts(turn)
    if (first) return first
    if (SLOT_PICK.test(message.trim()) && !turn.toolsUsed.includes('request_approval'))
      return `${NOTE} the user just picked a delivery slot. Call request_approval now with the chosen productIds, recipientId, this slot and the cardId if a card was written.)`
    return undefined
  }
