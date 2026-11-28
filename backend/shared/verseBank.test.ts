import { describe, expect, it } from 'vitest'
import type { OccasionType } from '../../src/shared/contracts'
import type { Generate } from './bedrock'
import { accidentalRepeat, composeCard, parsePicks } from './cardWriter'
import { toneKey, unseenPairs } from './ngram'
import { checkVerse, syllables } from './poem'
import { STANZAS, audienceOf, fillStanza, isFirstYear, kinFor, selfFor, stanzasFor, type Audience } from './verseBank'

// Every term a stanza may be filled with, per audience (kinship term → self term)
const FILLS: Record<Exclude<Audience, 'any'>, [string, string][]> = {
  parent: [['mẹ', 'con'], ['ba', 'con'], ['bố', 'con'], ['bà', 'cháu'], ['ông', 'cháu']],
  partner: [['em', 'anh'], ['anh', 'em']],
  senior: [['anh', 'em'], ['chị', 'em'], ['sếp', 'em']],
  teacher: [['cô', 'em'], ['thầy', 'em']],
  peer: [['bạn', 'mình']],
  junior: [['con', 'mình'], ['cháu', 'mình']],
}
const ALL_FILLS = Object.values(FILLS).flat()

const ctx = {
  senderName: 'Khôi',
  recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' },
  occasionType: 'birthday' as const,
}
const lucBat = { mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi', occasionType: 'birthday' } as const

const fillsFor = (audiences: Audience[]) =>
  audiences.includes('any') ? ALL_FILLS : audiences.flatMap((a) => FILLS[a as Exclude<Audience, 'any'>])

describe('verse bank', () => {
  it('has unique ids and 4-line stanzas', () => {
    expect(new Set(STANZAS.map((s) => s.id)).size).toBe(STANZAS.length)
    for (const s of STANZAS) expect(s.text.split('\n')).toHaveLength(4)
  })

  // The guarantee the bank exists for: whoever it is filled for, it is valid lục bát of natural word pairs
  it.each(STANZAS.map((s) => [s.id, s] as const))('%s is valid lục bát for every fill', (_id, stanza) => {
    for (const [k, s] of fillsFor(stanza.audiences)) {
      const text = fillStanza(stanza.text, k, s)
      const check = checkVerse(text, 'luc_bat')
      expect(check.errors, `${k}/${s}:\n${text}`).toEqual([])
      // Word pairs inside each phrase (a comma ends one); the filled-in terms count as names
      const keep = new Set([toneKey(k), toneKey(s)])
      const unseen = text.split(/[\n,;]/).flatMap((phrase) => unseenPairs(syllables(phrase), keep))
      expect(unseen, `${k}/${s}:\n${text}`).toEqual([])
    }
  })

  it('covers every occasion for every audience with at least 3 stanzas', () => {
    const occasions: OccasionType[] = ['birthday', 'anniversary', 'women_day', 'teacher_day', 'tet', 'wedding', 'farewell', 'thank_you', 'other']
    const audiences: Audience[] = ['parent', 'partner', 'senior', 'teacher', 'peer', 'junior', 'any']
    const thin = occasions.flatMap((o) =>
      audiences.flatMap((a) => (stanzasFor(o, a).length < 3 ? [`${o}/${a}: ${stanzasFor(o, a).length}`] : [])),
    )
    expect(thin).toEqual([])
  })

  it('composeCard: Nova picks 3 stanzas and adds a personal line; the verse is never changed', async () => {
    const prompts: string[] = []
    const generate: Generate = async ({ prompt }) => {
      prompts.push(prompt)
      return '```json\n[{"i": 2, "line": "Năm nay con gửi mẹ hộp trà sen mẹ thích."}, {"i": 1, "line": "Con thương mẹ."}, {"i": 2}, {"i": 3}]\n```'
    }
    const trace: string[] = []
    const options = await composeCard(lucBat, ctx, generate, trace)
    expect(prompts).toHaveLength(1) // one Nova call
    expect(options).toHaveLength(3)
    expect(options.every((o) => o.verseChecked && o.style === 'luc_bat')).toBe(true)
    const [poem, line] = options[0].message.split('\n\n')
    expect(checkVerse(poem, 'luc_bat').ok).toBe(true)
    expect(line).toBe('Năm nay con gửi mẹ hộp trà sen mẹ thích.')
    expect(options[2].message.includes('\n\n')).toBe(false) // no line for that pick
    // the candidates are birthday stanzas filled for "mẹ" / "con"
    expect(prompts[0]).toMatch(/Mẹ|mẹ/)
    expect(prompts[0]).not.toMatch(/\{k\}|\{s\}/)
    expect(trace[0]).toMatch(/^Kho thơ: \d+ bài hợp dịp này \(mẹ\/con\)/)
  })

  it('composeCard: if Nova fails, the first 3 stanzas go out without a line', async () => {
    const failing: Generate = async () => {
      throw Object.assign(new Error('Rate exceeded'), { name: 'ThrottlingException' })
    }
    const options = await composeCard({ ...lucBat, occasionType: 'tet' }, { ...ctx, recipient: { name: 'Anh Tuấn', relationship: 'client', kinshipTerm: 'anh' } }, failing)
    expect(options).toHaveLength(3)
    expect(options.every((o) => o.verseChecked && checkVerse(o.message, 'luc_bat').ok)).toBe(true)
    expect(options.some((o) => o.message.includes('{'))).toBe(false)
  })

  it('a first anniversary never gets "bao năm" stanzas, and only then gets the first-year one', () => {
    expect(isFirstYear(['Kỷ niệm 1 năm yêu nhau'])).toBe(true)
    expect(isFirstYear(['một năm bên nhau'])).toBe(true)
    expect(isFirstYear(['11 năm', 'năm mới', 'Khôi yêu Bảo nhất trên đời'])).toBe(false)
    const first = stanzasFor('anniversary', 'partner', true).map((s) => s.id)
    expect(first).toContain('partner-anni-first')
    expect(first).not.toContain('partner-anni-1')
    const later = stanzasFor('anniversary', 'partner').map((s) => s.id)
    expect(later).toContain('partner-anni-1')
    expect(later).not.toContain('partner-anni-first')
  })

  it('drops a prose line with an accidental doubled word, keeps normal reduplication', () => {
    expect(accidentalRepeat('Nhớ ngày đầu tay nắm nắm chặt, anh yêu em nhất trên đời.')).toBe(true)
    expect(accidentalRepeat('Anh yêu em mãi mãi.')).toBe(false)
    expect(accidentalRepeat('Một năm bên nhau, Khôi vẫn yêu Bảo nhất trên đời.')).toBe(false)
    expect(parsePicks('[{"i":1,"line":"tay nắm nắm chặt"}]', 2)).toEqual([{ i: 0, line: undefined }])
  })

  it('parsePicks keeps valid, unique picks', () => {
    expect(parsePicks('[{"i":1,"line":"**Chúc mẹ** vui"},{"i":1},{"i":9},{"i":"2","line":"a\\nb"}]', 3)).toEqual([
      { i: 0, line: 'Chúc mẹ vui' },
      { i: 1, line: 'a b' },
    ])
    expect(parsePicks('xin lỗi', 3)).toEqual([])
  })

  it('maps the seeded recipients to an audience and terms', () => {
    expect([audienceOf('mother', 'mẹ'), kinFor('parent', 'mẹ'), selfFor('parent', 'mother', 'mẹ')]).toEqual(['parent', 'mẹ', 'con'])
    expect([audienceOf('partner', 'em'), selfFor('partner', 'partner', 'em')]).toEqual(['partner', 'anh'])
    expect(audienceOf('colleague', 'chị')).toBe('senior')
    expect(audienceOf('client', 'anh')).toBe('senior')
    expect(audienceOf('teacher', 'cô')).toBe('teacher')
    expect(audienceOf('niece', 'cháu')).toBe('junior')
    expect(audienceOf('friend', 'bạn')).toBe('peer')
    expect(kinFor('partner', 'em / người yêu')).toBe('em')
    expect(fillStanza('{K} ơi {s} nhớ {k}', 'mẹ', 'con')).toBe('Mẹ ơi con nhớ mẹ')
  })
})
