import { describe, expect, it } from 'vitest'
import type { Conversation, UiBlock } from '../shared/contracts'
import { isValidEmail } from './text'
import { itemsFromConversation } from './useAgentChat'

const block: UiBlock = {
  blockId: 'b-1',
  kind: 'gift_options',
  options: [{ productId: 'p-tea', name: 'Bộ trà sen', merchant: 'Trà Xanh', price: 420_000, imageUrl: '', why: 'Mẹ thích trà sen' }],
}

describe('itemsFromConversation and isValidEmail', () => {
  it('rebuilds chat items with masked text and UI blocks from a saved conversation', () => {
    const conv: Conversation = {
      id: 'conv-1',
      title: 'Sinh nhật mẹ',
      updatedAt: '2026-12-02T10:00:00Z',
      messages: [
        { role: 'user', text: 'Mã OTP [đã ẩn]', createdAt: '2026-12-02T10:00:00Z' },
        {
          role: 'assistant',
          text: 'Đây là gợi ý cho mẹ.',
          blocks: [block],
          createdAt: '2026-12-02T10:00:05Z',
        },
      ],
    }
    const items = itemsFromConversation(conv)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ role: 'user', text: 'Mã OTP [đã ẩn]' })
    expect(items[1]).toMatchObject({
      role: 'assistant',
      status: 'done',
      parts: [{ type: 'block', block }, { type: 'text', text: 'Đây là gợi ý cho mẹ.' }],
    })
  })

  it('validates recipient emails including domain TLD', () => {
    expect(isValidEmail('me@gmail.com')).toBe(true)
    expect(isValidEmail('a@b')).toBe(false)
    expect(isValidEmail('not-an-email')).toBe(false)
  })
})
