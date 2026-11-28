import { describe, expect, it } from 'vitest'
import type { Generate } from './bedrock'
import { composeCard } from './cardWriter'
import {
  CARD_EXAMPLE,
  checkCouplet,
  numbered,
  parseIdeas,
  parseNumbered,
  parseScores,
  rhymeCandidates,
  writeLucBat,
} from './lucBat'
import { checkVerse, isBang, rhymes, syllables } from './poem'

const c = (six: string, eight: string) => ({ six: syllables(six), eight: syllables(eight) })

describe('helpers', () => {
  it('the card example in the prompt is valid lục bát', () => {
    expect(checkVerse(CARD_EXAMPLE, 'luc_bat')).toMatchObject({ ok: true, errors: [] })
  })

  it('parses numbered couplets in the shapes Nova returns', () => {
    const want = { six: ['Sáng', 'nay', 'ấm', 'chén', 'trà', 'thơm'], eight: ['Con', 'xa', 'vẫn', 'nhớ', 'bữa', 'cơm', 'quê', 'nhà'] }
    expect(parseNumbered('6: 1.Sáng 2.nay 3.ấm 4.chén 5.trà 6.thơm\n8: 1.Con 2.xa 3.vẫn 4.nhớ 5.bữa 6.cơm 7.quê 8.nhà')).toEqual(want)
    expect(
      parseNumbered(
        '<thinking>count</thinking>\n**6:** 1. Sáng 2. nay 3. ấm 4. chén 5. trà 6. thơm,\n\n**8:** 1) Con 2) xa 3) vẫn 4) nhớ 5) bữa 6) cơm 7) quê 8) nhà.',
      ),
    ).toEqual(want)
    // no numbers: plain lines, label dropped
    expect(parseNumbered('Câu 1: Sáng nay ấm chén trà thơm\nCâu 2: Con xa vẫn nhớ bữa cơm quê nhà')).toEqual(want)
    expect(parseNumbered('Xin lỗi, tôi không thể')).toBeUndefined()
    expect(parseNumbered(numbered(want))).toEqual(want)
  })

  it('checks one couplet and points at the slot to repair', () => {
    expect(checkCouplet(c('Sáng nay ấm chén trà thơm', 'Con xa vẫn nhớ bữa cơm quê nhà')).ok).toBe(true)
    expect(checkCouplet(c('Mừng mẹ thêm tuổi chưa già', 'Mắt cười vẫn sáng như là ngày xưa'), 'nhà').ok).toBe(true)

    const count = checkCouplet(c('Sáng nay ấm chén trà thơm', 'Con xa vẫn nhớ bữa cơm ở quê nhà'))
    expect(count.errors).toEqual(['Line 8 has 9 syllables; it needs exactly 8.'])

    const rhyme8 = checkCouplet(c('Sáng nay ấm chén trà thơm', 'Con xa vẫn nhớ bữa ăn quê nhà'))
    expect(rhyme8.slots).toEqual([{ line: 8, syllable: 6, rhymeWith: 'thơm' }])

    // line 6 must pick up the rhyme of the couplet before
    const link = checkCouplet(c('Mừng mẹ thêm tuổi an vui', 'Mắt cười vẫn sáng như là ngày xưa'), 'nhà')
    expect(link.ok).toBe(false)
    expect(link.slots[0]).toEqual({ line: 6, syllable: 6, rhymeWith: 'nhà' })

    const trac = checkCouplet(c('Sáng nay ấm chén trà thơm', 'Con xa vẫn nhớ bữa cơm mẹ nấu'))
    expect(trac.slots).toEqual([{ line: 8, syllable: 8 }])

    // the same word twice is not a rhyme
    expect(checkCouplet(c('Sáng nay ấm chén trà thơm', 'Con xa vẫn nhớ chén thơm quê nhà')).ok).toBe(false)
  })

  it('offers common thanh bằng rhyme words from the dictionary', () => {
    const words = rhymeCandidates('thơm', 18, ['cơm'])
    expect(words.length).toBeGreaterThan(3)
    expect(words).not.toContain('cơm')
    expect(words).not.toContain('thơm')
    expect(words.every((w) => isBang(w) && rhymes(w, 'thơm'))).toBe(true)
    expect(rhymeCandidates('thương').slice(0, 3)).toEqual(['đường', 'vương', 'hương'])
  })

  it('parses ideas and scores leniently', () => {
    expect(parseIdeas('```json\n{"ideas": ["Mẹ thích trà", "Chúc mẹ khỏe"]}\n```')).toEqual(['Mẹ thích trà', 'Chúc mẹ khỏe'])
    expect(parseIdeas('không có')).toBeUndefined()
    expect(parseScores('Here: [{"i":2,"score":4.5},{"i":1,"score":"3"},{"i":9,"score":5}]', 2)).toEqual([3, 4.5])
    expect(parseScores('oops', 2)).toEqual([undefined, undefined])
  })
})

// A scripted model keyed on which prompt it gets
const C1_OK = '6: 1.Sáng 2.nay 3.ấm 4.chén 5.trà 6.thơm\n8: 1.Con 2.xa 3.vẫn 4.nhớ 5.bữa 6.cơm 7.quê 8.nhà'
const C1_LONG = '6: 1.Sáng 2.nay 3.ấm 4.chén 5.trà 6.thơm\n8: 1.Con 2.xa 3.vẫn 4.nhớ 5.bữa 6.cơm 7.ở 8.quê 9.nhà'
const C1_ALT = '6: 1.Chiều 2.nay 3.gió 4.thổi 5.hiên 6.nhà\n8: 1.Con 2.ngồi 3.nhớ 4.mẹ 5.pha 6.trà 7.năm 8.xưa'
const C2_FOR_NHA = '6: 1.Mừng 2.mẹ 3.thêm 4.tuổi 5.chưa 6.già\n8: 1.Mắt 2.cười 3.vẫn 4.sáng 5.như 6.là 7.ngày 8.xưa'
const C2_FOR_XUA = '6: 1.Mong 2.mẹ 3.vui 4.khỏe 5.nắng 6.mưa\n8: 1.Nụ 2.cười 3.ấm 4.áp 5.như 6.vừa 7.đôi 8.mươi'

function scripted(opts: { rank?: string; never?: boolean } = {}) {
  const calls: string[] = []
  let c1 = 0
  const generate: Generate = async ({ prompt }) => {
    calls.push(prompt)
    if (opts.never) return new Promise<string>(() => {})
    if (prompt.startsWith('You will write')) return '{"ideas": ["Mẹ thích trà, sáng nào cũng pha", "Chúc mẹ khỏe, con ở xa vẫn nhớ"]}'
    if (prompt.startsWith('Write couplet 1')) return [C1_LONG, C1_OK, 'xin lỗi', C1_ALT, C1_OK, C1_LONG][c1++ % 6]
    if (prompt.startsWith('This is couplet 1')) return C1_OK
    if (prompt.startsWith('Write couplet 2')) return prompt.includes('MUST rhyme with "nhà"') ? C2_FOR_NHA : C2_FOR_XUA
    if (prompt.startsWith('These are')) return opts.rank ?? '[{"i":1,"score":5},{"i":2,"score":3}]'
    return ''
  }
  return { generate, calls }
}

describe('writeLucBat', () => {
  it('plans, drafts couplet 1, links couplet 2 to its rhyme, and ranks whole poems', async () => {
    const { generate, calls } = scripted()
    const { poems, steps } = await writeLucBat('system', generate)

    // couplet 2 is told the rhyme of couplet 1's last word, with dictionary candidates
    const second = calls.find((p) => p.startsWith('Write couplet 2') && p.includes('MUST rhyme with "nhà"'))!
    expect(second).toMatch(/MUST rhyme with "nhà".*e\.g\. one of: .*già/s)
    expect(second).toContain('Chúc mẹ khỏe, con ở xa vẫn nhớ')

    expect(poems.map((p) => p.text)).toEqual([
      'Sáng nay ấm chén trà thơm\nCon xa vẫn nhớ bữa cơm quê nhà\nMừng mẹ thêm tuổi chưa già\nMắt cười vẫn sáng như là ngày xưa',
      'Chiều nay gió thổi hiên nhà\nCon ngồi nhớ mẹ pha trà năm xưa\nMong mẹ vui khỏe nắng mưa\nNụ cười ấm áp như vừa đôi mươi',
    ])
    expect(poems.map((p) => [p.score, p.natural])).toEqual([
      [5, true],
      [3, false],
    ])
    expect(poems.every((p) => checkVerse(p.text, 'luc_bat').ok)).toBe(true)
    expect(steps[0]).toContain('Mẹ thích trà')
    expect(steps[1]).toBe('Cặp 1: 6 bản → 3 đạt luật')
    expect(steps.some((s) => s.startsWith('Chấm độ tự nhiên: 5 · 3'))).toBe(true)
  })

  it('repairs the closest failures with the exact problem when too few pass', async () => {
    const { generate, calls } = scripted()
    let n = 0
    const fewer: Generate = async (req) => {
      if (req.prompt.startsWith('Write couplet 1')) return n++ === 0 ? C1_OK : C1_LONG
      return generate(req)
    }
    const { steps } = await writeLucBat('system', fewer)
    const repair = calls.find((p) => p.startsWith('This is couplet 1'))!
    expect(repair).toContain('Line 8 has 9 syllables; it needs exactly 8.')
    expect(repair).toContain('Keep line 6 exactly as it is.')
    expect(steps[1]).toMatch(/^Cặp 1: 6 bản → 1 đạt luật · sửa 3 bản → \+3$/)
  })

  it('gives up within the time budget instead of hanging', async () => {
    const { generate } = scripted({ never: true })
    const started = Date.now()
    const { poems } = await writeLucBat('system', generate, { budgetMs: 300 })
    expect(poems).toEqual([])
    expect(Date.now() - started).toBeLessThan(2500)
  })
})

describe('composeCard lục bát', () => {
  const ctx = {
    senderName: 'Khôi',
    recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' },
    occasionType: 'birthday' as const,
  }
  const req = { mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi' } as const

  it('badges only poems that pass the rules and read naturally, and reports its steps', async () => {
    const { generate } = scripted()
    const trace: string[] = []
    const options = await composeCard(req, ctx, generate, trace)
    expect(options.map((o) => o.verseChecked)).toEqual([true, undefined])
    expect(options[0].message).toMatch(/^Sáng nay ấm chén trà thơm/)
    expect(trace.length).toBeGreaterThan(3)
  })

  it('reports a model error instead of an empty card when every call fails', async () => {
    const failing: Generate = async () => {
      throw Object.assign(new Error('Rate exceeded'), { name: 'ThrottlingException' })
    }
    await expect(composeCard(req, ctx, failing)).rejects.toMatchObject({ name: 'ThrottlingException' })
  })

  it('drops poems scored as nonsense', async () => {
    const { generate } = scripted({ rank: '[{"i":1,"score":4},{"i":2,"score":2}]' })
    const options = await composeCard(req, ctx, generate)
    expect(options).toHaveLength(1)
    expect(options[0].verseChecked).toBe(true)
  })
})
