import type { OccasionType } from '../shared/contracts'

// Theme-matched card backgrounds (K4.12). There is no image model this account may call (PLAN.md B4.9), so
// "✨" picks one of the pre-made template layouts (src/assets/card-templates, 6 themes × 4 layouts) for the
// theme the words point to: "lì xì cho cháu" → Tết, "kỷ niệm 1 năm yêu nhau" → the wedding/love set. Used by the
// agent's compose_card (backend) and the Card studio's "✨" button, so both pick the same way.

export type CardTheme = 'birthday' | 'women' | 'teacher' | 'tet' | 'wedding' | 'thanks'

export const LAYOUTS = ['corners', 'band', 'pattern', 'bold'] as const

// Same occasion → theme mapping as the card templates (src/lib/cardTemplates.ts)
export const THEME_FOR_OCCASION: Record<OccasionType, CardTheme> = {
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

// Accent-folded words or phrases (matched as whole words) that point to each theme
const WORDS: Record<CardTheme, string[]> = {
  tet: ['tet', 'li xi', 'lixi', 'nam moi', 'mung xuan', 'don xuan', 'giao thua', 'mung tuoi', 'phat tai', 'an khang', 'tan nien', 'lunar new year', 'new year'],
  wedding: ['cuoi', 'dam cuoi', 'mung cuoi', 'yeu', 'yeu nhau', 'tinh yeu', 'nguoi yeu', 'ky niem', 'valentine', 'vo', 'chong', 'ban gai', 'ban trai', 'tram nam', 'love', 'wedding', 'anniversary'],
  women: ['8/3', '20/10', 'phu nu', 'chi em', 'women'],
  teacher: ['20/11', 'nha giao', 'thay co', 'thay giao', 'co giao', 'teacher'],
  thanks: ['cam on', 'tri an', 'chia tay', 'tam biet', 'thank', 'thanks', 'farewell'],
  birthday: ['sinh nhat', 'tuoi moi', 'thoi noi', 'birthday'],
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')

// The theme the text talks about most, or the fallback's theme (an occasion, or the current card's theme) when no
// word matches or two themes tie
export function themeFor(text: string, fallbackTo: OccasionType | CardTheme = 'other'): CardTheme {
  const words = ` ${fold(text).replace(/[^a-z0-9/]+/g, ' ')} `
  const fallback = (THEME_FOR_OCCASION as Record<string, CardTheme>)[fallbackTo] ?? (fallbackTo as CardTheme)
  let best: CardTheme = fallback
  let bestHits = 0
  let tie = false
  for (const [theme, list] of Object.entries(WORDS) as [CardTheme, string[]][]) {
    // Longest phrases first, each match used up, so "người yêu" counts once rather than also as "yêu"
    let rest = words
    let hits = 0
    for (const w of [...list].sort((a, b) => b.length - a.length))
      if (rest.includes(` ${w} `)) {
        hits++
        rest = rest.split(` ${w} `).join('  ')
      }
    if (hits > bestHits) [best, bestHits, tie] = [theme, hits, false]
    else if (hits && hits === bestHits) tie = true
  }
  return bestHits && !tie ? best : fallback
}

// A random layout of that theme, different from the current one when there is a current one
export function pickThemeBackground(theme: CardTheme, current?: string, random = Math.random): string {
  const ids = LAYOUTS.map((l) => `${theme}-${l}`).filter((id) => id !== current)
  return ids[Math.floor(random() * ids.length)]
}
