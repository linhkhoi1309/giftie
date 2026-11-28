import { describe, expect, it } from 'vitest'
import { checkCouplet, rhymeCandidates } from './lucBat'
import { bigramsLoaded, decodeBigrams, encodeBigrams, fluency, pairCount, toneKey, unseenPairs } from './ngram'
import { syllables } from './poem'

const s = syllables

describe('ngram', () => {
  it('keys ignore where the tone mark sits', () => {
    expect(toneKey('khoẻ')).toBe(toneKey('khỏe'))
    expect(toneKey('Hoà')).toBe(toneKey('hòa'))
    expect(toneKey('ma')).not.toBe(toneKey('mà'))
  })

  it('round-trips the binary format', () => {
    const t = decodeBigrams(encodeBigrams(['a0', 'b0', 'c0'], [[2 * 32768 + 1, 7], [1, 70000]]))
    expect([...t.keys]).toEqual([1, 2 * 32768 + 1])
    expect([...t.counts]).toEqual([65535, 7])
    expect(t.ids.get('c0')).toBe(2)
  })

  it('ships with the committed corpus table', () => {
    expect(bigramsLoaded()).toBe(true)
    expect(pairCount('quê', 'nhà')).toBeGreaterThan(100)
    expect(pairCount('mạnh', 'khoẻ')).toBe(pairCount('mạnh', 'khỏe'))
  })

  // Lines from the live test of 28/11: what Nova wrote and rated 4–5/5
  it('flags word salad and passes ordinary lines', () => {
    expect(unseenPairs(s('Con nhớ bà lan hồ bồ để nhà'))).toContain('hồ bồ')
    expect(unseenPairs(s('Chúc giới bài ảnh em nha mãi phai')).length).toBeGreaterThan(2)
    expect(unseenPairs(s('Mẹ yêu trà sen Tây quà Hồ và'))).toContain('tây quà')
    for (const ok of ['Con xa vẫn nhớ bữa cơm quê nhà', 'Chúc thầy mạnh khoẻ bình an', 'Cùng nhau đi hết con đường'])
      expect(unseenPairs(s(ok))).toEqual([])
    expect(fluency(s('Cùng nhau đi hết con đường'))).toBeGreaterThan(fluency(s('Thảm bàn công chăm sinh ta')))
  })

  it('skips names the card is about', () => {
    expect(unseenPairs(s('Chúc Vy luôn mãi xinh tươi'), new Set([toneKey('vy')]))).toEqual([])
  })
})

describe('lục bát with the word-pair check', () => {
  it('a couplet with an unseen pair fails and names it', () => {
    const c = { six: s('Mẹ yêu trà sen Tây Hồ'), eight: s('Con nhớ bà lan hồ bồ để nhà') }
    const check = checkCouplet(c)
    expect(check.ok).toBe(false)
    expect(check.unseen).toContain('hồ bồ')
    expect(check.errors.join(' ')).toMatch(/^.*Line 8: .*"hồ bồ".*not natural Vietnamese/)
  })

  it('rhyme candidates that fit the neighbouring word come first', () => {
    // "... bữa ___ quê": "cơm" really follows "bữa"
    expect(rhymeCandidates('thơm', 5, [], { before: 'bữa', after: 'quê' })[0]).toBe('cơm')
  })
})
