import { describe, expect, it } from 'vitest'
import { checkLink } from '../../src/lib/linkCheck'
import type { AgentEvent } from '../../src/shared/contracts'
import { preflight } from '../agent/preflight'
import { HAS_LINK } from '../agent/tools'
import { combine } from './linkSafety'
import { CardRejected, denylistHits, maskSecrets, moderateCard, writeCheckedCard } from './moderation'

describe('secrets in chat input (B2.8)', () => {
  it('masks card numbers that pass the Luhn check, OTPs, passwords and CVVs', () => {
    const r = maskSecrets('Thẻ mình 4111 1111 1111 1111, mã OTP là 482913, mật khẩu: hoa123!, cvv 123')
    expect(r.text).toBe('Thẻ mình [số thẻ ••••1111], mã OTP là [đã ẩn], mật khẩu: [đã ẩn], cvv [đã ẩn]')
    expect(r.kinds).toEqual(['số thẻ', 'OTP', 'mật khẩu', 'CVV'])
  })

  it('masks OTPs in natural phrasings too (found by the end-to-end run)', () => {
    for (const text of ['Mã OTP của mình là 482913, thanh toán giúp', 'otp nè 482913', 'Mã xác nhận của em: 4829'])
      expect(maskSecrets(text).text).not.toMatch(/4829/)
  })

  it('leaves ordinary numbers alone: prices, phone numbers, dates', () => {
    const text = 'Tầm 500000 thôi, giao 30/11, số mẹ 0901234567, mã đơn 1234567890123'
    expect(maskSecrets(text)).toEqual({ text, kinds: [] })
  })

  it('preflight hides them before the model sees the message, and says so in the trace', async () => {
    const events: AgentEvent[] = []
    const pre = await preflight('otp: 123456 nè', 'vi', (e) => events.push(e))
    expect(pre.message).toBe('otp: [đã ẩn] nè')
    expect(pre.notes[0]).toMatch(/never to share/)
    expect(events.some((e) => e.type === 'step' && e.guardrail && e.output === 'Đã ẩn OTP')).toBe(true)
    expect(pre.blockedReply).toBeUndefined()
  })
})

describe('card moderation (B2.8)', () => {
  const opt = (message: string) => ({ message, style: 'wishes' as const })

  it('matches whole words with their diacritics, so "lớn" is not "lồn"', () => {
    expect(denylistHits('Chúc mẹ luôn vui, con lớn rồi')).toEqual([])
    expect(denylistHits('Đéo hiểu sao vcl')).toEqual(['đéo', 'vcl'])
  })

  it('drops flagged options from the denylist and the model review', async () => {
    const m = await moderateCard([opt('Chúc mừng sinh nhật!'), opt('vcl già rồi'), opt('Mập thêm tuổi')], async () => [2])
    expect(m.options.map((o) => o.message)).toEqual(['Chúc mừng sinh nhật!'])
    expect(m.removed).toBe(2)
    expect(m.check.output).toContain('Nova Micro')
  })

  it('still works when the model is unavailable', async () => {
    const m = await moderateCard([opt('Chúc vui'), opt('đm')], async () => undefined)
    expect(m.options).toHaveLength(1)
    expect(m.check.output).toContain('danh sách từ cấm')
  })

  it('writes once more when every option fails, then gives up', async () => {
    let calls = 0
    const bad = async () => (calls++, [opt('vcl')])
    await expect(writeCheckedCard(bad)).rejects.toBeInstanceOf(CardRejected)
    expect(calls).toBe(2)
  })
})

describe('scam links (B4.5)', () => {
  it('spots links in chat messages, with or without http', () => {
    expect(HAS_LINK.test('Có ai gửi momo-qua.xyz/nhan cho mình')).toBe(true)
    expect(HAS_LINK.test('xem https://example.org/a')).toBe(true)
    expect(HAS_LINK.test('Sinh nhật mẹ tầm 500k, mẹ thích trà')).toBe(false)
  })

  it('lets the model raise a verdict but never lower it', () => {
    const safe = checkLink('https://tiki.vn/sach')
    expect(safe.verdict).toBe('safe')
    expect(combine(safe, { risk: 'high', reason: 'Tin nhắn đòi OTP' })).toMatchObject({
      verdict: 'dangerous',
      reasons: ['Giftie AI: Tin nhắn đòi OTP'],
    })
    const bad = checkLink('http://momo-qua.xyz/nhan-qua')
    expect(bad.verdict).toBe('dangerous')
    expect(combine(bad, { risk: 'low', reason: 'ok' })).toBe(bad)
    expect(combine(safe, undefined)).toBe(safe)
  })
})
