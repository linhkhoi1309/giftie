import { describe, expect, it } from 'vitest'
import { composeCardMock } from '../../src/mocks/cardWriterMock'
import { checkVerse, isBang, rhymeOf, rhymes, syllables } from './poem'

// Public-domain verse: Truyện Kiều (Nguyễn Du, 1820) and folk ca dao, plus our own demo card
const GOOD = [
  'Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau',
  'Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau\nTrải qua một cuộc bể dâu\nNhững điều trông thấy mà đau đớn lòng',
  'Bầu ơi thương lấy bí cùng\nTuy rằng khác giống nhưng chung một giàn',
  'Nhiễu điều phủ lấy giá gương\nNgười trong một nước phải thương nhau cùng',
  'Anh đi anh nhớ quê nhà\nNhớ canh rau muống nhớ cà dầm tương',
  'Thân em như tấm lụa đào\nPhất phơ giữa chợ biết vào tay ai',
  'Gió đưa cành trúc la đà\nTiếng chuông Trấn Vũ canh gà Thọ Xương',
  'Ai ơi bưng bát cơm đầy\nDẻo thơm một hạt đắng cay muôn phần',
  'Đường vô xứ Nghệ quanh quanh\nNon xanh nước biếc như tranh họa đồ',
  'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương\nLòng mẹ như nắng quê hương\nNgày ngày hạnh phúc, con đường thênh thang',
]

const BROKEN: [string, RegExp][] = [
  ['Chúc mẹ luôn mạnh khoẻ nhé mẹ\nCon thương mẹ nhiều lắm luôn luôn', /Line 1 has 7 syllables; it needs 6/],
  ['Chúc mẹ tuổi mới an vui\nMong mẹ sức khoẻ dồi dào mãi mãi luôn', /Line 2 has 9 syllables/],
  ['Mừng ngày sinh nhật của mẹ\nCon chúc mẹ luôn khoẻ mạnh vui tươi', /"mẹ".*thanh bằng/],
  ['Hôm nay sinh nhật của bà\nCon xin chúc mẹ mạnh khoẻ sống lâu', /must rhyme/],
  ['Mẹ ơi con nhớ mẹ nhiều\nCon về thăm mẹ buổi chiều hôm nay\nMẹ cười con thấy vui ghê', /pairs of lines/],
  [
    'Mẹ ơi con nhớ mẹ nhiều\nCon về thăm mẹ buổi chiều hôm nay\nMẹ cười rạng rỡ trên môi\nCon thương mẹ mãi suốt đời không thôi',
    /"nay" .* and "môi" .* must rhyme/,
  ],
  ['Happy birthday to you mom\nWishing you all the best today and more', /must rhyme|syllables/],
  ['Chúc mừng sinh nhật', /at least one 6-syllable line/],
  ['Trăm năm trong cõi người ta\nChữ tài chữ mệnh khéo là ghét nhau đó', /Line 2 has 9 syllables/],
  ['Chúc anh năm mới an khang\nVạn sự như ý giàu sang hơn người mãi', /Line 2 has 9 syllables/],
]

describe('helpers', () => {
  it('splits syllables without punctuation and finds rhymes', () => {
    expect(syllables('Ngày ngày hạnh phúc, con đường thênh thang!')).toHaveLength(8)
    expect(['thương', 'gì', 'qua', 'nghiêng', 'đường', 'ly'].map(rhymeOf)).toEqual([
      'ương',
      'i',
      'a',
      'iêng',
      'ương',
      'i',
    ])
    expect(rhymes('ta', 'là')).toBe('exact')
    expect(rhymes('đầy', 'cay')).toBe('near')
    expect(rhymes('hoa', 'ta')).toBe('near')
    expect(rhymes('trang', 'thương')).toBe(false)
    expect([isBang('ta'), isBang('là'), isBang('mẹ'), isBang('khỏe'), isBang('sắc')]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('checkVerse lục bát', () => {
  it.each(GOOD)('passes known-good verse %#', (poem) => {
    const r = checkVerse(poem, 'luc_bat')
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
  })

  it.each(BROKEN)('rejects broken verse %#', (poem, error) => {
    const r = checkVerse(poem, 'luc_bat')
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toMatch(error)
  })

  it('notes near rhymes as warnings, not errors', () => {
    const r = checkVerse(GOOD[7], 'luc_bat')
    expect(r.warnings).toContain('"đầy" / "cay" is a near rhyme.')
  })

  it('passes the lục bát options the mock card writer shows today', () => {
    const options = composeCardMock({ mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi' })
    for (const o of options) expect(checkVerse(o.message, 'luc_bat').errors).toEqual([])
  })
})

describe('checkVerse other styles', () => {
  it('counts syllables for 4- and 5-word verse and lets prose through', () => {
    expect(checkVerse('Mừng tuổi mẹ yêu\nChúc mẹ an vui', 'verse_4').ok).toBe(true)
    expect(checkVerse('Mừng tuổi mẹ yêu nhé\nChúc mẹ an vui', 'verse_4').errors).toEqual([
      'Line 1 has 5 syllables; Thơ 4 chữ needs 4 per line.',
    ])
    expect(checkVerse('Xuân về rộn ràng muôn nơi\nChúc nhà mình an vui', 'verse_5').ok).toBe(false)
    expect(checkVerse('Chúc mẹ sinh nhật vui!', 'wishes').ok).toBe(true)
  })
})
