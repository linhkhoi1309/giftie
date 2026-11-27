import { describe, expect, it } from 'vitest'
import type { Recipient } from '../shared/contracts'
import { composeCardMock } from './cardWriterMock'

const mom = { name: 'Mẹ', kinshipTerm: 'mẹ', relationship: 'mother' } as Recipient
const base = { mode: 'ai', length: 'medium', language: 'vi' } as const

describe('composeCardMock', () => {
  it('fills the kinship term and self term, capitalised at line starts', () => {
    const [first] = composeCardMock({ ...base, style: 'wishes' }, mom)
    expect(first.message.startsWith('Mẹ ơi, chúc mẹ')).toBe(true)
    expect(first.message).toContain('Con thương mẹ')
  })

  it('returns 3 lục bát options of 6-8 syllables, marked verse checked', () => {
    const options = composeCardMock({ ...base, style: 'luc_bat' }, mom)
    expect(options).toHaveLength(3)
    for (const o of options) {
      expect(o.verseChecked).toBe(true)
      expect(o.message.split('\n').map((l) => l.split(/\s+/).length)).toEqual([6, 8, 6, 8])
    }
  })

  it('fix_spelling tidies one draft', () => {
    const [o] = composeCardMock(
      { ...base, style: 'wishes', refine: 'fix_spelling', draft: '  chúc mẹ   vui ,khoẻ ' },
      mom,
    )
    expect(o.message).toBe('Chúc mẹ vui, khoẻ.')
  })

  it('shorter keeps the first sentence', () => {
    const [o] = composeCardMock(
      { ...base, style: 'wishes', refine: 'shorter', draft: 'Chúc mẹ vui. Con thương mẹ.' },
      mom,
    )
    expect(o.message).toBe('Chúc mẹ vui.')
  })
})
