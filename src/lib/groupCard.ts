import type { Contribution, GroupFund } from '../shared/contracts'

// The combined group card (PLAN.md K4.11 / B4.8, P2): every contributor's wish as its own line, signed by everyone
// who paid. The backend builds the same card when the fund orders, so keep the format in sync with B4.8.

const MAX_SIGNERS = 6

// Fund titles don't carry an occasion type, so pick the background from the words in the title
function templateFor(title: string): string {
  const s = title.toLowerCase()
  if (/cưới|wedding|💍/.test(s)) return 'wedding-pattern'
  if (/chia tay|farewell|cảm ơn|thank/.test(s)) return 'thanks-pattern'
  if (/thầy|cô giáo|20\/11|teacher/.test(s)) return 'teacher-pattern'
  if (/tết|tet/.test(s)) return 'tet-pattern'
  return 'birthday-pattern' // the "pattern" layout has a white panel: best for many short lines
}

export interface GroupCard {
  templateId: string
  message: string
  fromNames: string[]
  wishCount: number
  signerCount: number
}

export function buildGroupCard(
  fund: Pick<GroupFund, 'title'>,
  contributions: Contribution[],
  fallback: string,
): GroupCard {
  const paid = contributions.filter((c) => c.status === 'paid')
  const wishes = paid.filter((c) => c.wish?.trim())
  const names = paid.map((c) => c.name)
  return {
    templateId: templateFor(fund.title),
    message: wishes.length ? wishes.map((c) => `“${c.wish!.trim()}” — ${c.name}`).join('\n') : fallback,
    fromNames: names.length > MAX_SIGNERS ? [...names.slice(0, MAX_SIGNERS), `+${names.length - MAX_SIGNERS}`] : names,
    wishCount: wishes.length,
    signerCount: names.length,
  }
}
