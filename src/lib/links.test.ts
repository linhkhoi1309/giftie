import { describe, expect, it } from 'vitest'
import { agentLink, askLink, planGiftLink } from './links'

const params = (link: string) => {
  const out: Record<string, string> = {}
  new URLSearchParams(link.split('?')[1] ?? '').forEach((v, k) => (out[k] = v))
  return out
}

describe('agent deep links', () => {
  it('attaches the person and occasion, labelled with the occasion', () => {
    const link = planGiftLink(
      { id: 'r-me', name: 'Mẹ' },
      { id: 'o-1', title: 'Sinh nhật Mẹ' },
      'Giúp mình lên kế hoạch quà',
    )
    expect(link.startsWith('/agent?')).toBe(true)
    expect(params(link)).toEqual({
      recipientId: 'r-me',
      occasionId: 'o-1',
      label: 'Sinh nhật Mẹ',
      q: 'Giúp mình lên kế hoạch quà',
    })
  })

  it('labels a person-only link with their name', () => {
    expect(params(planGiftLink({ id: 'r-vy', name: 'Vy' }))).toEqual({ recipientId: 'r-vy', label: 'Vy' })
  })

  it('attaches a fund', () => {
    expect(params(agentLink({ fund: { id: 'fund-1', title: 'Sinh nhật anh Minh' } }))).toEqual({
      fundId: 'fund-1',
      label: 'Sinh nhật anh Minh',
    })
  })

  it('prefills a question with no chip, and encodes Vietnamese text', () => {
    const link = askLink('Gợi ý quà 20/11 & 8/3')
    expect(params(link)).toEqual({ q: 'Gợi ý quà 20/11 & 8/3' })
    expect(agentLink()).toBe('/agent')
  })
})
