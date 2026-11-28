import type { CardStyle } from '../../src/shared/contracts'

// Verse checker (PLAN.md §4.6). No Nova model writes valid lục bát in one shot (B0.2), so the card writer (B2.2)
// generates candidates, checks them here, retries with the errors, and only badges a card "verse checked" when
// it passes. Pure; errors are short English sentences that go straight back into the retry prompt.
//
// Lục bát, per 6/8 pair:
//   - syllable counts 6 and 8
//   - rhyme: syllable 6 of the 6-line ↔ syllable 6 of the 8-line; syllable 8 of the 8-line ↔ syllable 6 of the
//     next 6-line
//   - those rhyme syllables are thanh bằng (no tone mark, or the grave accent)
// Exact rhymes pass; near rhymes (vần thông: same ending, vowels from the same family, e.g. đầy/cay, dâu/đau)
// pass with a warning, since classical verse uses them. The 2-4-6 tone pattern is checked as warnings only.

export interface VerseCheck {
  ok: boolean
  errors: string[]
  warnings: string[]
}

// Tone marks only; vowel marks (ă â ê ô ơ ư: U+0306 U+0302 U+031B) stay
const TONES = /[̣̀́̃̉]/g
const TRAC = /[̣́̃̉]/ // sắc, ngã, hỏi, nặng; grave (huyền) is bằng
const INITIALS = [
  'ngh',
  'ng',
  'nh',
  'ch',
  'gh',
  'gi',
  'kh',
  'ph',
  'qu',
  'th',
  'tr',
  'b',
  'c',
  'd',
  'đ',
  'g',
  'h',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'x',
]

export function syllables(line: string): string[] {
  return line
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

export const isBang = (syllable: string) => !TRAC.test(syllable.normalize('NFD'))

// "thương" → "ương", "gì" → "i", "qua" → "a"
export function rhymeOf(syllable: string): string {
  const s = syllable.normalize('NFD').replace(TONES, '').normalize('NFC').toLowerCase()
  const initial = INITIALS.find((c) => s.startsWith(c) && s.length > c.length) ?? (s === 'gi' ? 'g' : '')
  const rest = s.slice(initial.length)
  return rest === 'y' ? 'i' : rest
}

// Vowel families for near rhymes, plus the glide spellings that sound alike (ay ~ ây, ai is different)
const FAMILY: Record<string, string> = {
  a: 'a',
  ă: 'a',
  â: 'a',
  e: 'e',
  ê: 'e',
  o: 'o',
  ô: 'o',
  ơ: 'o',
  i: 'i',
  y: 'i',
  u: 'u',
  ư: 'u',
}
function skeleton(rhyme: string): string {
  // Drop a medial o/u before another vowel ("oa" in hoa ~ "a" in ta, "uâ" in quân), then fold vowel families
  const core = rhyme.replace(/^[ou](?=[aăâeêơy])/, '')
  return [...core].map((c) => FAMILY[c] ?? c).join('')
}

export function rhymes(a: string, b: string): 'exact' | 'near' | false {
  const ra = rhymeOf(a)
  const rb = rhymeOf(b)
  if (ra === rb) return 'exact'
  return skeleton(ra) === skeleton(rb) ? 'near' : false
}

const lineList = (text: string) =>
  text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)

function checkLucBat(lines: string[]): VerseCheck {
  const errors: string[] = []
  const warnings: string[] = []
  if (lines.length < 2)
    return {
      ok: false,
      errors: ['Lục bát needs at least one 6-syllable line followed by an 8-syllable line.'],
      warnings,
    }
  if (lines.length % 2) errors.push(`Lục bát needs pairs of lines (6 then 8); this has ${lines.length} lines.`)

  const syl = lines.map(syllables)
  syl.forEach((s, i) => {
    const want = i % 2 === 0 ? 6 : 8
    if (s.length !== want) errors.push(`Line ${i + 1} has ${s.length} syllables; it needs ${want}.`)
  })
  if (errors.length) return { ok: false, errors, warnings }

  const need = (a: string, aw: string, b: string, bw: string) => {
    for (const [word, where] of [
      [a, aw],
      [b, bw],
    ])
      if (!isBang(word))
        errors.push(
          `"${word}" (${where}) must be thanh bằng (no tone mark or a grave accent) because it carries the rhyme.`,
        )
    const r = rhymes(a, b)
    if (!r) errors.push(`"${a}" (${aw}) and "${b}" (${bw}) must rhyme (vần "${rhymeOf(a)}" ≠ "${rhymeOf(b)}").`)
    else if (r === 'near') warnings.push(`"${a}" / "${b}" is a near rhyme.`)
  }
  for (let i = 0; i + 1 < syl.length; i += 2) {
    const six = syl[i]
    const eight = syl[i + 1]
    need(six[5], `line ${i + 1}, syllable 6`, eight[5], `line ${i + 2}, syllable 6`)
    const next = syl[i + 2]
    if (next) need(eight[7], `line ${i + 2}, syllable 8`, next[5], `line ${i + 3}, syllable 6`)
    // Classic tone pattern: syllables 2 and 6 bằng, 4 trắc (and 8 bằng on the 8-line)
    for (const [line, n] of [
      [six, i + 1],
      [eight, i + 2],
    ] as const) {
      if (!isBang(line[1])) warnings.push(`Line ${n}: syllable 2 "${line[1]}" is usually bằng.`)
      if (isBang(line[3])) warnings.push(`Line ${n}: syllable 4 "${line[3]}" is usually trắc.`)
    }
    if (!isBang(eight[7])) errors.push(`"${eight[7]}" (line ${i + 2}, syllable 8) must be thanh bằng.`)
  }
  return { ok: !errors.length, errors: [...new Set(errors)], warnings }
}

function checkCounts(lines: string[], n: number, name: string): VerseCheck {
  const errors = lines.flatMap((l, i) => {
    const c = syllables(l).length
    return c === n ? [] : [`Line ${i + 1} has ${c} syllables; ${name} needs ${n} per line.`]
  })
  if (lines.length < 2) errors.push(`${name} needs at least 2 lines.`)
  return { ok: !errors.length, errors, warnings: [] }
}

// Checks a card message against its style; prose styles always pass
export function checkVerse(text: string, style: CardStyle): VerseCheck {
  const lines = lineList(text)
  if (style === 'luc_bat') return checkLucBat(lines)
  if (style === 'verse_4') return checkCounts(lines, 4, 'Thơ 4 chữ')
  if (style === 'verse_5') return checkCounts(lines, 5, 'Thơ 5 chữ')
  return { ok: true, errors: [], warnings: [] }
}

// For picking the best of several attempts: fewer errors first, then fewer warnings
export const verseScore = (c: VerseCheck) => c.errors.length * 100 + c.warnings.length
