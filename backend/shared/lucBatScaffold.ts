import { rhymeOf } from './poem'

// Rhyme scaffolds for lục bát (B2.2 option 2). Live test 28/11: free-form Nova drafts passed 0/3 and came back
// near-identical. So the code picks the rhyme words (thanh bằng, from real rhyme groups) and fixes their positions;
// the model only fills the other syllables, returning each line as a JSON array so it counts syllable by syllable.
// A different scaffold per draft also keeps the drafts different. The verse checker still decides the badge.

// Warm, card-friendly thanh bằng words grouped by rhyme (each group shares rhymeOf exactly; see the test)
export const RHYME_GROUPS: string[][] = [
  ['thương', 'hương', 'đường', 'gương', 'phương', 'sương'],
  ['trang', 'ràng', 'sang', 'vàng', 'khang', 'mang'],
  ['an', 'lan', 'nhàn', 'chan', 'tan'],
  ['đời', 'ngời', 'trời', 'lời', 'khơi', 'vời'],
  ['trao', 'nào', 'dào', 'cao', 'sao', 'ngào'],
  ['tình', 'xinh', 'bình', 'vinh', 'mình', 'sinh'],
  ['mong', 'lòng', 'trong', 'song'],
  ['bên', 'nên', 'lên', 'bền', 'nền'],
  ['tươi', 'cười', 'người', 'mười'],
]

// Fixed words, as [line index, syllable index] → word (0-based)
export interface Scaffold {
  slots: [number, number, string][]
}

const LENGTHS = [6, 8, 6, 8]

function pick<T>(items: T[], n: number, rng: () => number): T[] {
  const pool = [...items]
  const out: T[] = []
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0])
  return out
}

// 4 lines (6-8-6-8). Rhyme A: L1#6 = L2#6. Rhyme B: L2#8 = L3#6 = L4#6. L4#8 from a third group (bằng).
export function makeScaffold(rng: () => number = Math.random): Scaffold {
  const [ga, gb, gc] = pick(RHYME_GROUPS, 3, rng)
  const [a1, a2] = pick(ga, 2, rng)
  const [b1, b2, b3] = pick(gb.length >= 3 ? gb : [...gb, ...gb], 3, rng)
  const [c1] = pick(gc, 1, rng)
  return {
    slots: [
      [0, 5, a1],
      [1, 5, a2],
      [1, 7, b1],
      [2, 5, b2],
      [3, 5, b3],
      [3, 7, c1],
    ],
  }
}

// "_ _ _ _ _ thương" etc.
export function skeletonLines(s: Scaffold): string[] {
  return LENGTHS.map((n, line) =>
    Array.from({ length: n }, (_, i) => s.slots.find(([l, p]) => l === line && p === i)?.[2] ?? '_').join(' '),
  )
}

export function scaffoldPrompt(s: Scaffold, angle: string): string {
  const lines = skeletonLines(s)
  return [
    `Write the card as a lục bát poem by filling this skeleton. ${angle}`,
    'Each _ is exactly ONE Vietnamese syllable (one written word, e.g. "mẹ", "hạnh", "phúc"). Keep the given words exactly where they are.',
    ...lines.map((l, i) => `Line ${i + 1} (${LENGTHS[i]} syllables): ${l}`),
    'The lines must read naturally and make sense for the recipient and occasion.',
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

// Which fixed words a poem moved or dropped, for the retry prompt
export function scaffoldErrors(poem: string, s: Scaffold): string[] {
  const lines = poem.split('\n').map((l) => l.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '').toLowerCase()))
  return s.slots
    .filter(([l, p, w]) => lines[l]?.[p] !== w)
    .map(([l, p, w]) => `Line ${l + 1}, syllable ${p + 1} must be "${w}".`)
}

// Sanity check used by the test: every group really shares one rhyme
export const groupRhymes = () => RHYME_GROUPS.map((g) => [...new Set(g.map(rhymeOf))])
