import type { OccasionType } from '../shared/contracts'

// AI background library (PLAN.md B4.9 / K4.12). No model can draw at request time on this account (the Lambda
// role can't call image models and no text-to-image model is offered in our regions), so the backgrounds are
// pre-generated from CloudShell by scripts/gen-backgrounds.mjs: each card template's layout as a sketch, restyled
// by Stability Control Sketch for one occasion × one interest theme. "✨ Generate" in the Card studio picks the
// best match for the person's interests with pickBackground, and labels it as an AI-generated background.

export type TemplateSet = 'birthday' | 'women' | 'teacher' | 'tet' | 'wedding' | 'thanks'

export interface AiBackground {
  id: string // "<set>-<theme>", also the file name: src/assets/ai-backgrounds/<id>.jpg
  set: TemplateSet
  theme: string
  tags: string[] // folded keywords matched against the person's interests
}

// Same occasion → template set mapping as the card templates (src/lib/cardTemplates.ts, backend TEMPLATE_SET)
export const SET_FOR: Record<OccasionType, TemplateSet> = {
  birthday: 'birthday',
  anniversary: 'wedding',
  wedding: 'wedding',
  women_day: 'women',
  teacher_day: 'teacher',
  tet: 'tet',
  farewell: 'thanks',
  thank_you: 'thanks',
  other: 'birthday',
}

// The interest themes each occasion is drawn in, with the words that select them
export const THEMES: { theme: string; tags: string[]; prompt: string }[] = [
  { theme: 'tea', tags: ['tra', 'ca phe', 'coffee', 'tea', 'matcha', 'phin'], prompt: 'tea cups, tea leaves and steam, soft watercolor' },
  { theme: 'flowers', tags: ['hoa', 'lan', 'cay', 'flower', 'plant', 'orchid', 'trong'], prompt: 'blooming orchids and lotus flowers, delicate watercolor' },
  { theme: 'music', tags: ['nhac', 'cai luong', 'music', 'trinh', 'hat'], prompt: 'musical notes and a vintage guitar, gentle pastel illustration' },
  { theme: 'sport', tags: ['chay', 'bong da', 'cau long', 'golf', 'the thao', 'run', 'yoga'], prompt: 'running shoes, badminton shuttlecocks and a football, cheerful flat illustration' },
  { theme: 'books', tags: ['sach', 'doc', 'book', 'hoc'], prompt: 'stacked books, reading glasses and a cup, cozy illustration' },
  { theme: 'travel', tags: ['du lich', 'travel', 'chup anh', 'film', 'phim'], prompt: 'paper planes, a film camera and postcards, airy illustration' },
  { theme: 'kids', tags: ['lego', 'robot', 'khung long', 'gau bong', 'cong chua', 've tranh', 'toy'], prompt: 'teddy bears, toy robots and balloons, playful crayon illustration' },
  { theme: 'beauty', tags: ['skincare', 'ao dai', 'nen thom', 'my pham', 'beauty', 'nen'], prompt: 'silk ribbons, scented candles and petals, elegant soft illustration' },
]

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')

// The background for this occasion whose theme matches the most interests; undefined when none matches, so the
// studio keeps the plain template rather than a random picture
export function pickBackground(library: AiBackground[], occasion: OccasionType, interests: string[]): AiBackground | undefined {
  const set = SET_FOR[occasion]
  const words = interests.map(fold)
  let best: { bg: AiBackground; score: number } | undefined
  for (const bg of library.filter((b) => b.set === set)) {
    const score = words.filter((w) => bg.tags.some((t) => w.includes(t))).length
    if (score && (!best || score > best.score)) best = { bg, score }
  }
  return best?.bg
}
