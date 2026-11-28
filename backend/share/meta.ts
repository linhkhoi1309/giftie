import type { GroupFund, OccasionType } from '../../src/shared/contracts'
import { buildGroupCard } from '../../src/lib/groupCard'

// Link previews for shared cards and funds (PLAN.md §4.8, B4.7). Zalo and Messenger read Open Graph tags from the
// HTML they fetch, and a React SPA has the same tags on every page. Amplify proxies /c/* and /g/* to the `share`
// Lambda, which serves the app's own index.html with this record's tags put in, so browsers boot the app at the
// same URL as usual (no redirect) and crawlers see a real title and image. The image is the card's template
// background as a static PNG (public/og/<templateId>.png, scripts/gen-og-images.mjs): the Lambda role has no S3,
// and the rendered card only exists in the browser.

export interface Meta {
  title: string
  description: string
  image: string
  url: string
}

const OCCASION: Partial<Record<OccasionType, string>> = {
  birthday: 'sinh nhật',
  anniversary: 'kỷ niệm',
  wedding: 'mừng cưới',
  women_day: 'ngày Phụ nữ',
  teacher_day: 'ngày Nhà giáo',
  tet: 'Tết',
  farewell: 'chia tay',
  thank_you: 'cảm ơn',
}

const vnd = (n: number) => `${n.toLocaleString('vi-VN')}₫`

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// The message itself stays out of the preview: only the recipient should read it, not everyone in a group chat
export function cardMeta(
  web: string,
  slug: string,
  card: { templateId: string; fromName: string; recipientName: string; occasionType?: string; transferAmount?: number },
): Meta {
  const what = OCCASION[card.occasionType as OccasionType]
  const to = card.recipientName ? ` ${card.recipientName}` : ' bạn'
  return {
    title: `${card.fromName} gửi${to} một tấm thiệp${what ? ` ${what}` : ''}${card.transferAmount ? ` kèm ${vnd(card.transferAmount)}` : ''} 💌`,
    description: 'Chạm để mở thiệp trên Giftie.',
    image: `${web}/og/${card.templateId}.png`,
    url: `${web}/c/${slug}`,
  }
}

export function fundMeta(web: string, slug: string, fund: Pick<GroupFund, 'title' | 'organizerName' | 'collected' | 'targetAmount'>): Meta {
  const pct = Math.min(100, Math.round((fund.collected / Math.max(1, fund.targetAmount)) * 100))
  return {
    title: `Cùng góp quà: ${fund.title}`,
    description: `${fund.organizerName} mời bạn góp. Đã góp ${pct}% (${vnd(fund.collected)} / ${vnd(fund.targetAmount)}).`,
    image: `${web}/og/${buildGroupCard(fund, [], '').templateId}.png`,
    url: `${web}/g/${slug}`,
  }
}

export const fallbackMeta = (web: string, path: string): Meta => ({
  title: 'Giftie: quà tặng có tâm, không lo quên dịp',
  description: 'Mở trên Giftie.',
  image: `${web}/og/birthday-corners.png`,
  url: `${web}${path}`,
})

export function ogTags(m: Meta): string {
  const t = escapeHtml(m.title)
  const d = escapeHtml(m.description)
  return [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Giftie">`,
    `<meta property="og:title" content="${t}">`,
    `<meta property="og:description" content="${d}">`,
    `<meta property="og:image" content="${escapeHtml(m.image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:url" content="${escapeHtml(m.url)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="description" content="${d}">`,
  ].join('\n    ')
}

// Puts the tags into the app's index.html: replaces its <title>, adds the tags before </head>
export function inject(index: string, m: Meta): string {
  const withTitle = /<title>[\s\S]*?<\/title>/i.test(index)
    ? index.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(m.title)}</title>`)
    : index.replace(/<\/head>/i, `<title>${escapeHtml(m.title)}</title>\n</head>`)
  return withTitle.replace(/<\/head>/i, `    ${ogTags(m)}\n  </head>`)
}
