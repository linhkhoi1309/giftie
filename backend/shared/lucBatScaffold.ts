import { isBang, rhymeOf, rhymes } from './poem'

// Rhyme scaffolds for lục bát (B2.2 option 2). Live tests 28/11:
// - free-form Nova drafts passed 0/3 and came back near-identical;
// - fixing ONE word per rhyme slot passed 4/9 but read as word salad ("tình yêu tan pháo dào"), because the model
//   built nonsense around a word it couldn't choose.
// So the code fixes the rhyme *groups* and their positions, and the model picks, from each group, words that fit
// the sentence. Lines come back as JSON arrays so it counts syllable by syllable. The verse checker still decides
// the badge.

// Warm, card-friendly thanh bằng words grouped by rhyme (each group shares rhymeOf exactly; see the test)
export const RHYME_GROUPS: string[][] = [
  ['thương', 'hương', 'đường', 'gương', 'phương', 'sương', 'vương', 'trường'],
  ['trang', 'ràng', 'sang', 'vàng', 'khang', 'mang', 'hàng', 'làng'],
  ['an', 'lan', 'nhàn', 'chan', 'tan', 'ban', 'đàn', 'ngàn'],
  ['đời', 'ngời', 'trời', 'lời', 'khơi', 'vời', 'mời', 'nơi'],
  ['trao', 'nào', 'dào', 'cao', 'sao', 'ngào', 'bao', 'vào'],
  ['tình', 'xinh', 'bình', 'vinh', 'mình', 'sinh', 'hình', 'kinh'],
  ['mong', 'lòng', 'trong', 'song', 'dòng', 'vòng'],
  ['bên', 'nên', 'lên', 'bền', 'nền', 'tên', 'quên'],
  ['tươi', 'cười', 'người', 'mười', 'mươi'],
]

export interface Scaffold {
  a: string[] // L1#6 and L2#6
  b: string[] // L2#8, L3#6 and L4#6
  c: string[] // L4#8
}

// Rhyme slots as [line, syllable index (0-based), group]
const SLOTS: [number, number, keyof Scaffold][] = [
  [0, 5, 'a'],
  [1, 5, 'a'],
  [1, 7, 'b'],
  [2, 5, 'b'],
  [3, 5, 'b'],
  [3, 7, 'c'],
]
const LENGTHS = [6, 8, 6, 8]

export function makeScaffold(rng: () => number = Math.random): Scaffold {
  const pool = [...RHYME_GROUPS]
  const take = () => pool.splice(Math.floor(rng() * pool.length), 1)[0]
  return { a: take(), b: take(), c: take() }
}

// "_ _ _ _ _ [A]" etc.
export function skeletonLines(): string[] {
  return LENGTHS.map((n, line) =>
    Array.from({ length: n }, (_, i) => {
      const slot = SLOTS.find(([l, p]) => l === line && p === i)
      return slot ? `[${slot[2].toUpperCase()}]` : '_'
    }).join(' '),
  )
}

export function scaffoldPrompt(s: Scaffold, angle: string): string {
  return [
    `Write the card as a lục bát poem that fits this skeleton. ${angle}`,
    'Each _ is exactly ONE Vietnamese syllable (one written word, e.g. "mẹ", "hạnh", "phúc").',
    ...skeletonLines().map((l, i) => `Line ${i + 1} (${LENGTHS[i]} syllables): ${l}`),
    `[A] (both places, two different words): one of ${s.a.join(', ')}`,
    `[B] (all three places, three different words): one of ${s.b.join(', ')}`,
    `[C]: one of ${s.c.join(', ')}`,
    'Meaning comes first: every line must be a natural, grammatical Vietnamese phrase that makes sense for this recipient and occasion. Choose the [A]/[B]/[C] words that fit your sentence, and build the sentence so they land in place. Read the poem back before answering.',
    'Answer with JSON only: {"lines": [[6 syllables], [8 syllables], [6 syllables], [8 syllables]]}, one string per syllable.',
  ].join('\n')
}

// The model's JSON → poem text; undefined if it isn't the expected shape
export function parseScaffoldAnswer(raw: string): string | undefined {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  try {
    const lines = (JSON.parse(json) as { lines?: unknown }).lines
    if (!Array.isArray(lines) || lines.length !== 4 || !lines.every((l) => Array.isArray(l))) return undefined
    return (lines as unknown[][])
      .map((l) =>
        l
          .map((w) => String(w).trim())
          .filter(Boolean)
          .join(' '),
      )
      .map((l) => l.charAt(0).toUpperCase() + l.slice(1))
      .join('\n')
  } catch {
    return undefined
  }
}

// Rhyme slots whose word doesn't belong to its group's rhyme, for the retry prompt
export function scaffoldErrors(poem: string, s: Scaffold): string[] {
  const lines = poem.split('\n').map((l) => l.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '').toLowerCase()))
  return SLOTS.flatMap(([l, p, g]) => {
    const word = lines[l]?.[p]
    const group = s[g]
    return word && rhymes(word, group[0]) === 'exact' && isBang(word)
      ? []
      : [`Line ${l + 1}, syllable ${p + 1} ("${word ?? '?'}") must be one of ${group.slice(0, 5).join(', ')}…`]
  })
}

// Sanity check used by the test: every group really shares one rhyme
export const groupRhymes = () => RHYME_GROUPS.map((g) => [...new Set(g.map(rhymeOf))])
