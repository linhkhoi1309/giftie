import { describe, expect, it } from 'vitest'
import { cardMeta, escapeHtml, fundMeta, inject } from './meta'

const WEB = 'https://main.example.amplifyapp.com'
const INDEX = '<!doctype html><html><head><meta charset="UTF-8"><title>Giftie</title><script type="module" src="/assets/index.js"></script></head><body><div id="root"></div></body></html>'

describe('link previews (B4.7)', () => {
  it('names the sender, the recipient and the occasion, never the card text', () => {
    const m = cardMeta(WEB, 'khoi-me-sn', { templateId: 'birthday-corners', fromName: 'Khôi', recipientName: 'Mẹ', occasionType: 'birthday' })
    expect(m).toMatchObject({
      title: 'Khôi gửi Mẹ một tấm thiệp sinh nhật 💌',
      image: `${WEB}/og/birthday-corners.png`,
      url: `${WEB}/c/khoi-me-sn`,
    })
    expect(cardMeta(WEB, 's', { templateId: 't', fromName: 'Khôi', recipientName: 'Vy', transferAmount: 500_000 }).title).toContain('kèm 500.000₫')
  })

  it('shows a fund’s progress and picks its background from the title', () => {
    const m = fundMeta(WEB, 'sinh-nhat-anh-minh', { title: 'Mừng cưới Hải 💍', organizerName: 'Lan', collected: 1_200_000, targetAmount: 2_000_000 })
    expect(m.title).toBe('Cùng góp quà: Mừng cưới Hải 💍')
    expect(m.description).toContain('60%')
    expect(m.image).toBe(`${WEB}/og/wedding-pattern.png`)
  })

  it('puts escaped tags into the app’s own index.html, which still boots', () => {
    const html = inject(INDEX, { title: 'A "quoted" <b>', description: 'd & e', image: `${WEB}/og/x.png`, url: `${WEB}/c/x` })
    expect(html).toContain('<title>A &quot;quoted&quot; &lt;b&gt;</title>')
    expect(html).toContain('<meta property="og:description" content="d &amp; e">')
    expect(html.indexOf('og:image')).toBeLessThan(html.indexOf('</head>'))
    expect(html).toContain('<script type="module" src="/assets/index.js"></script>')
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(escapeHtml(`'`)).toBe('&#39;')
  })
})
