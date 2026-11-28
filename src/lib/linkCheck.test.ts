import { describe, expect, it } from 'vitest'
import { checkLink as checkLinkMock, extractUrl } from './linkCheck'

describe('checkLinkMock', () => {
  it('finds the link inside a pasted message', () => {
    expect(extractUrl('Bạn nhận được quà! Vào https://momo-qua.xyz/nhan-qua ngay.')).toBe('https://momo-qua.xyz/nhan-qua')
    expect(extractUrl('vào bit.ly/abc123 nhé')).toBe('bit.ly/abc123')
  })

  it('flags a fake MoMo gift page as dangerous', () => {
    const v = checkLinkMock('https://m0mo-qua.xyz/nhan-qua?id=1')
    expect(v.verdict).toBe('dangerous')
    expect(v.reasons.some((r) => r.includes('MoMo'))).toBe(true)
  })

  it('treats OTP requests and urgency in the message as dangerous', () => {
    const v = checkLinkMock('https://example.com/qua', 'Nhập mã OTP trong 5 phút để nhận quà')
    expect(v.verdict).toBe('dangerous')
  })

  it('marks a shortened link as suspicious, not dangerous', () => {
    expect(checkLinkMock('https://bit.ly/3xYz').verdict).toBe('suspicious')
  })

  it('trusts official domains', () => {
    const v = checkLinkMock('https://www.momo.vn/khuyen-mai')
    expect(v.verdict).toBe('safe')
    expect(v.reasons[0]).toContain('MoMo')
  })
})
