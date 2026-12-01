import type { Message } from '@aws-sdk/client-bedrock-runtime'
import type { UiBlock } from '../../src/shared/contracts'
import { areaFromAddress } from '../shared/slots'
import { fold } from './catalog'
import type { Nudge } from './loop'
import { SLOT_PICK } from './tools'

// One-time reminders when Nova is about to end a turn without a step it should have taken (runTurn's `nudge`).
// Its held-back reply is never shown; the corrected one is. Seen live on 28/11: Nova describes products and
// prices in text instead of calling present_options, prices a physical gift without the slot picker, or answers a
// slot pick with "shall I order?" instead of the approval card. Evals on 29/11 showed Nova answering a plain
// reminder with text again, so a nudge that names a tool also forces the next call to use it.

type PriceBlock = Extract<UiBlock, { kind: 'price_breakdown' }>
export type Turn = { toolsUsed: string[]; blocks: UiBlock[]; text?: string }

const NOTE = '(Note from the Giftie app, not the user:'

export function showSearchedGifts({ toolsUsed, blocks }: Turn): Exclude<Nudge, string> | undefined {
  const shown = (kind: string) => blocks.some((b) => b.kind === kind)
  if (toolsUsed.includes('search_catalog') && !shown('gift_options') && !shown('price_breakdown') && !shown('group_fund'))
    return {
      text: `${NOTE} you searched the catalog but showed no gift cards. Call present_options with the best 1–3 results now and keep your text to one short sentence without prices.)`,
      tool: 'present_options',
    }
  // A shipping line means a physical gift: it needs the slot picker before approval
  const physical = blocks.some(
    (b) => b.kind === 'price_breakdown' && (b as PriceBlock).lines.some((l) => l.label === 'Phí giao hàng'),
  )
  if (physical && !shown('slot_picker'))
    return {
      text: `${NOTE} this gift needs delivery, but no slot picker was shown. Call get_delivery_slots with the recipientId and the gift now, then ask the user to pick a time in one short sentence.)`,
      tool: 'get_delivery_slots',
    }
  return undefined
}

// "Cả nhóm muốn góp tiền…", "the team wants to chip in": a group gift, paid through a fund, never a slot + approval
export const GROUP_GIFT = /\b(gop|gop tien|gop quy|ca nhom|ca team|nhom gom|chip in|group gift)\b/
// "Lấy máy massage đó", "Chọn cái đầu tiên", "I'll take the tea set": the user picks a gift that was shown
export const GIFT_PICK = /^(lay|chon|minh chon|toi chon|em chon|minh lay|toi lay|take|i'?ll take|i pick|i choose)\b/

// The message the card's "💸 Send money with it" button sends (src/i18n transfer.message, both languages)
export const TRANSFER_ASK = /^(gui thiep nay kem|send this card with)\b/

// "Thêm bạn Hoa…", "lưu chị Ngọc giúp mình", "… vào danh bạ", "add Hoa to my people": save the person now (evals
// add-friend / unknown-person-offer-save: Nova asked for the address and the kinship term instead)
export const ADD_PERSON =
  /\b(them|luu)\s+(ban|chi|anh|em|co|chu|bac|me|ba|bo|ong|sep|thay|dong nghiep|nguoi than|nguoi yeu)\b|\bvao (danh ba|nguoi than)\b|\b(add|save)\b.{0,40}\b(contacts?|my people|friend|people)\b/

// "Mình sẽ tìm kiếm ngay cho bạn.", "I'll check your list": Nova announces a step, then ends the turn without it
// (evals danang-egift-only / over-cap-blocked 29/11)
export const PROMISE =
  /\b(minh|em|toi) (se|dang|can) (tim|kiem tra|xem|tra cuu|goi y|de xuat)|\bde minh (tim|xem|kiem tra)|\bi'?ll (search|look|check|find|suggest)|\blet me (search|look|check|find)/
const GIFT_TALK = /\b(qua|tang|mua|gift|present|buy)\b/

const FUND_TOOLS = ['create_group_fund', 'get_group_fund']
const SOLO_CHECKOUT = ['optimize_vouchers', 'get_delivery_slots', 'request_approval']

// What the user wrote earlier in this chat (oldest first), without the app's own notes, for nudgesFor's `recent`
export const userTexts = (history: Message[]): string[] =>
  history
    .filter((m) => m.role === 'user')
    .flatMap((m) => (m.content ?? []).flatMap((b) => (b.text && !b.text.startsWith('(') ? [b.text] : [])))

// `recent`: the user's previous messages in this chat, newest last. Since a fund no longer needs names, the pick
// that follows a group ask ("Lấy bộ nồi") doesn't say "nhóm" itself; the ask before it does.
export const nudgesFor =
  (message: string, recent: string[] = []) =>
  (turn: Turn): Nudge | undefined => {
    const text = fold(message.trim())
    const picked = GIFT_PICK.test(text)
    const group = GROUP_GIFT.test(text) || (picked && recent.slice(-2).some((m) => GROUP_GIFT.test(fold(m))))
    if (group) {
      // Eval new-group-fund 29/11: create_group_fund failed on a guessed id and Nova ended the turn without the card
      if (turn.toolsUsed.includes('create_group_fund') && !turn.blocks.some((b) => b.kind === 'group_fund'))
        return {
          text: `${NOTE} the group fund wasn't created. Fix what create_group_fund's error says (the savedPeople and productIds it lists) and call it again.)`,
          tool: 'create_group_fund',
        }
      if (turn.toolsUsed.some((t) => FUND_TOOLS.includes(t))) return undefined
      // Eval new-group-fund: after the pick and the names, Nova answered in text instead of creating the fund
      if (picked && !turn.toolsUsed.length)
        return {
          text: `${NOTE} the user picked the gift for the group. Call create_group_fund now with the productIds and the recipientId; add members only if the user named them (the link lets anyone join).)`,
          tool: 'create_group_fund',
        }
      // Eval new-group-fund: Nova asked "who's in the group?" before showing any gift
      if (!turn.toolsUsed.length)
        return {
          text: `${NOTE} this is a group gift. Show gift ideas first: call search_catalog with the group's total budget, then present_options. Don't ask who is chipping in: the fund's link lets anyone join.)`,
          tool: 'search_catalog',
        }
      // A group gift has no price card, slot picker or approval card: the fund prices and buys it
      if (turn.toolsUsed.some((t) => SOLO_CHECKOUT.includes(t)))
        return `${NOTE} this is a group gift: don't price it, pick a slot or ask for approval. Once the gift is picked, call create_group_fund; otherwise ask which gift in one short question.)`
      if (!turn.toolsUsed.includes('search_catalog')) return undefined
    }
    const first = showSearchedGifts(turn)
    if (first) return first
    if (SLOT_PICK.test(message.trim()) && !turn.toolsUsed.includes('request_approval'))
      return {
        text: `${NOTE} the user just picked a delivery slot. Call request_approval now with the chosen productIds, recipientId, this slot and the cardId if a card was written.)`,
        tool: 'request_approval',
      }
    // Asked where to deliver after a slot pick, the user answers with an address: finish the order with it
    if (areaFromAddress(message) && recent.slice(-1).some((m) => SLOT_PICK.test(m.trim())) && !turn.toolsUsed.includes('request_approval'))
      return {
        text: `${NOTE} the user just gave the delivery address. Call request_approval again with the same items, recipientId, slot and cardId, plus this address (and deliverTo "sender" if it is their own).)`,
        tool: 'request_approval',
      }
    if (ADD_PERSON.test(text) && !turn.toolsUsed.includes('save_recipient'))
      return {
        text: `${NOTE} the user asked to save this person. Call save_recipient now with the name, relationship and whatever else they said; don't ask for more first.)`,
        tool: 'save_recipient',
      }
    // "💸 Send money with it" on a card (K4.7) sends this exact phrase: it always means a card + money transfer
    if (TRANSFER_ASK.test(text) && !turn.toolsUsed.includes('request_transfer_approval'))
      return {
        text: `${NOTE} the user wants to send this card with money. Call request_transfer_approval now with the amount, the recipientId and the cardId of the card just written.)`,
        tool: 'request_transfer_approval',
      }
    // Eval over-cap-blocked: Nova refused a picked gift over the monthly cap instead of pricing it
    if (picked && !turn.toolsUsed.length)
      return {
        text: `${NOTE} the user picked a gift. Call optimize_vouchers with it and the recipientId now, even if it is over their caps: the approval card shows the cap and the app blocks that payment.)`,
        tool: 'optimize_vouchers',
      }
    if (!turn.blocks.length && PROMISE.test(fold(turn.text ?? ''))) {
      const gift = GIFT_TALK.test(text) && !turn.toolsUsed.includes('search_catalog')
      return {
        text: `${NOTE} you said you would look something up but ended without doing it. Do it now with your tools${gift ? ': call search_catalog for this gift, then present_options' : ''}; ask a question only if it truly can't be done without the answer.)`,
        tool: gift ? 'search_catalog' : undefined,
      }
    }
    return undefined
  }
