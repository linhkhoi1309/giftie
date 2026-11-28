import { describe, expect, it } from 'vitest'
import type { Generate } from './bedrock'
import { cleanCardText, composeCard } from './cardWriter'

const GOOD = [
  'Hôm nay tuổi mới sang trang\nGửi mẹ lời chúc rộn ràng yêu thương\nMong mẹ vui khoẻ an khương\nNgày ngày hạnh phúc, con đường thênh thang',
  'Tuổi mới thêm một mùa xuân\nChúc mẹ vui khoẻ, muôn phần bình an\nNụ cười rạng rỡ hân hoan\nBao điều may mắn chứa chan tình nồng',
]
const BAD = 'Chúc mẹ luôn mạnh khoẻ nhé mẹ\nCon thương mẹ nhiều lắm luôn luôn'

// A fake model: first-round drafts come from `drafts` in order; fix requests (prompts quoting the errors) from `fixes`
function fake(drafts: string[], fixes: string[] = []) {
  const calls: { prompt: string; system: string }[] = []
  let d = 0
  let f = 0
  const generate: Generate = async ({ prompt, system }) => {
    calls.push({ prompt, system })
    if (prompt.startsWith('This draft breaks')) return fixes[f++] ?? BAD
    const out = drafts[d++]
    if (out === 'THROW') throw new Error('throttled')
    return out ?? BAD
  }
  return { generate, calls }
}

const ctx = {
  senderName: 'Khôi',
  recipient: { name: 'Mẹ', relationship: 'mother', kinshipTerm: 'mẹ' },
  occasionType: 'birthday' as const,
}
// 'both': the free-form writer (Vietnamese lục bát from scratch goes through lucBat.ts, tested in lucBat.test.ts)
const lucBat = { mode: 'ai', style: 'luc_bat', length: 'medium', language: 'both' } as const

describe('composeCard verse', () => {
  it('drafts 5 in parallel and ranks the ones that pass the checker first', async () => {
    const { generate, calls } = fake([BAD, GOOD[0], BAD, GOOD[1], BAD], [GOOD[0].replace('Hôm nay', 'Hôm qua')])
    const options = await composeCard(lucBat, ctx, generate)
    expect(options.map((o) => o.verseChecked)).toEqual([true, true, true])
    expect(options[0].message).toBe(GOOD[0])
    // one retry round fixing up to 3 failures (only one fix was needed to reach 3 passing)
    expect(calls.filter((c) => c.prompt.startsWith('This draft breaks'))).toHaveLength(3)
    expect(calls[0].system).toMatch(/Address them as "mẹ"; the sender calls themselves "con"/)
  })

  it('sends the checker’s errors back and stops after 2 rounds, badging only real passes', async () => {
    const { generate, calls } = fake([BAD, BAD, BAD, 'THROW', GOOD[0]])
    const options = await composeCard(lucBat, ctx, generate)
    const fixes = calls.filter((c) => c.prompt.startsWith('This draft breaks'))
    expect(fixes).toHaveLength(6) // 2 rounds × 3 worst-but-closest failures
    expect(fixes[0].prompt).toMatch(/Line 1 has 7 syllables; it needs 6/)
    expect(options).toHaveLength(2) // GOOD[0] + the deduplicated BAD
    expect(options.map((o) => o.verseChecked)).toEqual([true, undefined])
  })
})

describe('composeCard prose and refine', () => {
  it('writes 3 prose options from different angles', async () => {
    const { generate, calls } = fake(['Lựa chọn 1: "Chúc mẹ vui!"', '**Mẹ ơi**, sinh nhật vui nha', 'Con thương mẹ'])
    const options = await composeCard({ ...lucBat, style: 'wishes', length: 'short' }, ctx, generate)
    expect(options.map((o) => o.message)).toEqual(['Chúc mẹ vui!', 'Mẹ ơi, sinh nhật vui nha', 'Con thương mẹ'])
    expect(new Set(calls.map((c) => c.prompt)).size).toBe(3)
    expect(calls[0].system).toMatch(/one sentence/)
  })

  it('fixes spelling with one deterministic call, even for a poem', async () => {
    const { generate, calls } = fake(['Chúc mẹ sinh nhật vui vẻ.'])
    const options = await composeCard(
      { ...lucBat, refine: 'fix_spelling', draft: 'chuc me sinh nhat vui ve' },
      ctx,
      generate,
    )
    expect(options).toEqual([{ message: 'Chúc mẹ sinh nhật vui vẻ.', style: 'luc_bat' }])
    expect(calls).toHaveLength(1)
    expect(calls[0].prompt).toMatch(/^Fix only spelling/)
  })

  it('fails loudly when the model is down', async () => {
    const { generate } = fake(['THROW', 'THROW', 'THROW'])
    await expect(composeCard({ ...lucBat, style: 'formal' }, ctx, generate)).rejects.toThrow(/every draft failed/)
  })
})

describe('cleanCardText', () => {
  it('strips thinking, markdown, labels and quotes', () => {
    expect(cleanCardText('<thinking>đếm âm</thinking>\n"Chúc **mẹ** vui"')).toBe('Chúc mẹ vui')
    expect(cleanCardText('Bài 1: Hôm nay tuổi mới sang trang')).toBe('Hôm nay tuổi mới sang trang')
  })
})
