import { describe, expect, it } from 'vitest'
import type { UiBlock } from '../../src/shared/contracts'
import { SLOT_PICK, dropRepeatedOptions, resolveSlot } from './tools'

const shown: UiBlock[] = [
  {
    blockId: 'b',
    kind: 'gift_options',
    options: [
      { productId: 'p-men-care', name: 'Bộ chăm sóc da nam', merchant: 'm', price: 690_000, imageUrl: '', why: '' },
      {
        productId: 'p-cai-luong',
        name: 'Vé xem cải lương (2 vé)',
        merchant: 'm',
        price: 400_000,
        imageUrl: '',
        why: '',
      },
    ],
  },
]

describe('dropRepeatedOptions', () => {
  it('removes lines that repeat shown gifts or prices, keeps the rest', () => {
    const text =
      'Chọn quà cho anh Tuấn:\n\nBộ chăm sóc da nam 690.000₫ - trang trọng\nVé xem cải lương (2 vé) - trải nghiệm\nMón khác tầm 300k\n\nBạn thích mẫu nào?'
    expect(dropRepeatedOptions(text, shown)).toBe('Chọn quà cho anh Tuấn:\n\nBạn thích mẫu nào?')
  })

  it('leaves text alone when no cards were shown', () => {
    expect(dropRepeatedOptions('Tầm 500k được không?', [])).toBe('Tầm 500k được không?')
  })
})

describe('dropRepeatedOptions with a card', () => {
  it('drops lines that repeat the card shown this turn', () => {
    const card: UiBlock[] = [
      {
        blockId: 'c',
        kind: 'card_preview',
        cardId: 'card-1',
        templateId: 'birthday-corners',
        message: 'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương',
        style: 'luc_bat',
        options: [{ message: 'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương', style: 'luc_bat' }],
      },
    ]
    expect(dropRepeatedOptions('Thiệp đây nhé:\nHôm nay tuổi mới sang trang\nBạn thích bài nào?', card)).toBe(
      'Thiệp đây nhé:\nBạn thích bài nào?',
    )
    expect(dropRepeatedOptions('Giá 500k nhé', card)).toBe('Giá 500k nhé') // prices only matter next to gift cards
  })
})

describe('request_approval slot resolution', () => {
  const TODAY = '2026-11-28'
  it('accepts a slot id, the slot picker text as the id, or the user message', () => {
    expect(resolveSlot('slot-2026-11-30-0900', '', TODAY)?.slotId).toBe('slot-2026-11-30-0900')
    expect(resolveSlot('Giao T2, 30/11, 18:00–20:00', '', TODAY)).toMatchObject({ from: '18:00', fee: 15_000 })
    expect(resolveSlot(undefined, 'Giao T2, 30/11, 14:00–16:00', TODAY)?.from).toBe('14:00')
    expect(resolveSlot('slot-2026-11-28-0900', 'ok', TODAY)).toBeUndefined() // same-day isn't offered
  })

  it('recognises slot picks in both languages', () => {
    expect(SLOT_PICK.test('Giao T2, 30/11, 09:00–11:00')).toBe(true)
    expect(SLOT_PICK.test('Deliver Mon, 30/11, 09:00–11:00')).toBe(true)
    expect(SLOT_PICK.test('giao hàng mấy giờ?')).toBe(false)
  })
})
