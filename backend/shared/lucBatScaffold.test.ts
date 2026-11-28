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
} from './lucBatScaffold'
import { checkVerse, isBang } from './poem'

// Deterministic "random" for repeatable scaffolds
const seq = (...xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]
}

describe('rhyme groups', () => {
  it('each group shares exactly one rhyme, and every word is thanh bằng', () => {
    expect(groupRhymes().every((r) => r.length === 1)).toBe(true)
    expect(RHYME_GROUPS.flat().every(isBang)).toBe(true)
  })
})

describe('makeScaffold', () => {
  it('fixes A at L1#6/L2#6, B at L2#8/L3#6/L4#6 and a third group at L4#8', () => {
    const s = makeScaffold(seq(0, 0.2, 0.5, 0.1, 0.9, 0.3))
    const lines = skeletonLines(s)
    expect(lines.map((l) => l.split(' ').length)).toEqual([6, 8, 6, 8])
    // Filling every blank with a neutral bằng syllable gives a poem that passes the checker
    const filled = lines.map((l) => l.replaceAll('_', 'vui')).join('\n')
    expect(checkVerse(filled, 'luc_bat').errors).toEqual([])
  })

  it('varies between drafts', () => {
    const many = new Set(Array.from({ length: 20 }, () => skeletonLines(makeScaffold()).join('|')))
    expect(many.size).toBeGreaterThan(10)
  })
})

describe('parsing and repair hints', () => {
  const s = makeScaffold(seq(0.1, 0.4, 0.7, 0.2, 0.5, 0.8))

  it('turns the JSON answer into poem lines, ignoring text around it', () => {
    const lines = skeletonLines(s).map((l) => l.replaceAll('_', 'mẹ').split(' '))
    const poem = parseScaffoldAnswer(`Đây nhé: ${JSON.stringify({ lines })} ✨`)
    expect(poem?.split('\n')).toHaveLength(4)
    expect(poem?.startsWith('Mẹ')).toBe(true)
    expect(scaffoldErrors(poem!, s)).toEqual([])
    expect(parseScaffoldAnswer('no json')).toBeUndefined()
    expect(parseScaffoldAnswer('{"lines":[["a"]]}')).toBeUndefined()
  })

  it('names fixed words the model moved', () => {
    const [, , word] = s.slots[0]
    const broken = skeletonLines(s)
      .map((l) => l.replaceAll('_', 'mẹ'))
      .join('\n')
      .replace(word, 'khác')
    expect(scaffoldErrors(broken, s)).toEqual([`Line 1, syllable 6 must be "${word}".`])
  })

  it('asks for one syllable per array item', () => {
    expect(scaffoldPrompt(s, 'Warm.')).toMatch(/Line 2 \(8 syllables\): _ _ _ _ _ \S+ _ \S+/)
  })
})

describe('composeCard with scaffolds', () => {
  it('sends each lục bát draft its own skeleton and badges the fills that pass', async () => {
    const prompts: string[] = []
    // A model that fills the skeleton it's given (reading the "Line n (...): ..." lines of the prompt)
    const generate: Generate = async ({ prompt }) => {
      prompts.push(prompt)
      const lines = [...prompt.matchAll(/^Line \d \(\d syllables\): (.+)$/gm)].map((m) =>
        m[1].replaceAll('_', 'yêu').split(' '),
      )
      return JSON.stringify({ lines })
    }
    const options = await composeCard(
      { mode: 'ai', style: 'luc_bat', length: 'medium', language: 'vi' },
      { senderName: 'Khôi', recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' } },
      generate,
    )
    expect(prompts).toHaveLength(5) // all passed, no retries
    expect(new Set(prompts).size).toBe(5)
    expect(options).toHaveLength(3)
    expect(options.every((o) => o.verseChecked)).toBe(true)
  })
})
