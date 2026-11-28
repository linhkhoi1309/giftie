import { describe, expect, it } from 'vitest'
import type { Generate } from './bedrock'
import { composeCard } from './cardWriter'
import {
  RHYME_GROUPS,
  groupRhymes,
  makeScaffold,
  parseScaffoldAnswer,
  scaffoldErrors,
  scaffoldPrompt,
  skeletonLines,
  type Scaffold,
} from './lucBatScaffold'
import { checkVerse, isBang } from './poem'

// Deterministic "random" for repeatable scaffolds
const seq = (...xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]
}

// Fills a skeleton like a model would: blanks with a neutral bằng syllable, [A]/[B]/[C] with distinct group words
function fill(s: Scaffold, blank = 'vui'): string {
  const used = { A: 0, B: 0, C: 0 }
  return skeletonLines()
    .map((l) =>
      l
        .split(' ')
        .map((w) => {
          const m = /^\[([ABC])\]$/.exec(w)
          if (!m) return w === '_' ? blank : w
          const key = m[1] as 'A' | 'B' | 'C'
          return s[key.toLowerCase() as keyof Scaffold][used[key]++]
        })
        .join(' '),
    )
    .join('\n')
}

describe('rhyme groups', () => {
  it('each group shares exactly one rhyme, every word is thanh bằng, and there are enough words', () => {
    expect(groupRhymes().every((r) => r.length === 1)).toBe(true)
    expect(RHYME_GROUPS.flat().every(isBang)).toBe(true)
    expect(RHYME_GROUPS.every((g) => g.length >= 5 && new Set(g).size === g.length)).toBe(true)
  })
})

describe('makeScaffold', () => {
  it('uses three different groups, and any choice from them passes the rhyme rules', () => {
    const s = makeScaffold(seq(0, 0.5, 0.9))
    expect(new Set([s.a[0], s.b[0], s.c[0]]).size).toBe(3)
    expect(skeletonLines().map((l) => l.split(' ').length)).toEqual([6, 8, 6, 8])
    expect(skeletonLines()[1]).toBe('_ _ _ _ _ [A] _ [B]')
    expect(checkVerse(fill(s), 'luc_bat').errors).toEqual([])
  })

  it('varies between drafts', () => {
    const many = new Set(Array.from({ length: 20 }, () => JSON.stringify(makeScaffold())))
    expect(many.size).toBeGreaterThan(8)
  })
})

describe('parsing and repair hints', () => {
  const s = makeScaffold(seq(0.1, 0.4, 0.7))

  it('turns the JSON answer into poem lines, ignoring text around it', () => {
    const lines = fill(s, 'mẹ')
      .split('\n')
      .map((l) => l.split(' '))
    const poem = parseScaffoldAnswer(`Đây nhé: ${JSON.stringify({ lines })} ✨`)
    expect(poem?.split('\n')).toHaveLength(4)
    expect(poem?.startsWith('Mẹ')).toBe(true)
    expect(scaffoldErrors(poem!, s)).toEqual([])
    expect(parseScaffoldAnswer('no json')).toBeUndefined()
    expect(parseScaffoldAnswer('{"lines":[["a"]]}')).toBeUndefined()
  })

  it('names rhyme slots holding a word from the wrong rhyme', () => {
    const lines = fill(s, 'mẹ').split('\n')
    const words = lines[0].split(' ')
    words[5] = 'khỏe'
    lines[0] = words.join(' ')
    expect(scaffoldErrors(lines.join('\n'), s)).toEqual([
      `Line 1, syllable 6 ("khỏe") must be one of ${s.a.slice(0, 5).join(', ')}…`,
    ])
  })

  it('lists each group’s words and asks for meaning first', () => {
    const p = scaffoldPrompt(s, 'Warm.')
    expect(p).toContain(`[A] (both places, two different words): one of ${s.a.join(', ')}`)
    expect(p).toMatch(/Meaning comes first/)
  })
})

describe('composeCard with scaffolds', () => {
  it('sends each lục bát draft its own scaffold and badges the fills that pass', async () => {
    const prompts: string[] = []
    // A model that fills the skeleton with the first allowed words
    const generate: Generate = async ({ prompt }) => {
      prompts.push(prompt)
      const group = (k: string) => prompt.match(new RegExp(`^\\[${k}\\][^:]*: one of (.+)$`, 'm'))![1].split(', ')
      const s: Scaffold = { a: group('A'), b: group('B'), c: group('C') }
      return JSON.stringify({
        lines: fill(s, 'yêu')
          .split('\n')
          .map((l) => l.split(' ')),
      })
    }
    const options = await composeCard(
      { mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi' },
      { senderName: 'Khôi', recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' } },
      generate,
    )
    expect(prompts).toHaveLength(5) // all passed, no retries
    expect(options).toHaveLength(3)
    expect(options.every((o) => o.verseChecked)).toBe(true)
  })
})
