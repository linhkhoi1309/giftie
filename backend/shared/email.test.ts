import { describe, expect, it } from 'vitest'
import type { Order } from '../../src/shared/contracts'
import { emailSender, giftEmail, isEmail, sendGiftEmail, type Mail } from './email'

const parcel: Pick<Order, 'type' | 'items' | 'transferAmount' | 'deliverySlot'> = {
  type: 'gift',
  items: [{ productId: 'p-tra-sen', name: 'Trà sen Tây Hồ', price: 390_000, quantity: 1 }],
  deliverySlot: { slotId: 'slot-2026-12-03-0900', date: '2026-12-03', from: '09:00', to: '11:00', fee: 0 },
}

describe('giftEmail', () => {
  it('says who it is from, what is coming and when, with the card link', () => {
    const m = giftEmail({ senderName: 'Khôi', recipient: { name: 'Mẹ' }, order: parcel, cardUrl: 'https://x.app/c/abc', lang: 'vi' })
    expect(m.subject).toBe('Khôi gửi tặng bạn một món quà 🎁')
    expect(m.text).toContain('Chào Mẹ,')
    expect(m.text).toContain('Trà sen Tây Hồ')
    expect(m.text).toMatch(/09:00–11:00/)
    expect(m.text).toContain('https://x.app/c/abc')
    expect(m.html).toContain('href="https://x.app/c/abc"')
  })

  it('describes a money transfer and escapes names in the HTML', () => {
    const m = giftEmail({
      senderName: '<b>Khôi</b>',
      recipient: { name: 'Vy' },
      order: { type: 'transfer', items: [], transferAmount: 500_000 },
      lang: 'en',
    })
    expect(m.subject).toBe('<b>Khôi</b> sent you a gift 🎁')
    expect(m.text).toContain('500.000₫ with a card')
    expect(m.html).toContain('&lt;b&gt;Khôi&lt;/b&gt;')
    expect(m.html).not.toContain('<b>Khôi</b>')
  })
})

describe('emailSender', () => {
  const calls: { url: string; init: RequestInit }[] = []
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response('{}', { status: 201 })
  }) as unknown as typeof fetch
  const mail: Mail = { to: 'me@example.com', toName: 'Mẹ', subject: 's', html: '<p>h</p>', text: 't' }

  it('is off without a key or a sender', () => {
    expect(emailSender({})).toBeUndefined()
    expect(emailSender({ EMAIL_API_KEY: 'k' })).toBeUndefined()
  })

  it('calls Brevo by default and Resend when chosen', async () => {
    await emailSender({ EMAIL_API_KEY: 'k1', EMAIL_FROM: 'a@b.co' }, fakeFetch)!(mail)
    await emailSender({ EMAIL_API_KEY: 'k2', EMAIL_FROM: 'a@b.co', EMAIL_PROVIDER: 'resend' }, fakeFetch)!(mail)
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email')
    expect((calls[0].init.headers as Record<string, string>)['api-key']).toBe('k1')
    expect(JSON.parse(calls[0].init.body as string).to).toEqual([{ email: 'me@example.com', name: 'Mẹ' }])
    expect(calls[1].url).toBe('https://api.resend.com/emails')
    expect((calls[1].init.headers as Record<string, string>).authorization).toBe('Bearer k2')
  })
})

describe('sendGiftEmail', () => {
  const base = { senderName: 'Khôi', order: parcel, lang: 'vi' as const }
  const now = new Date('2026-12-01T03:00:00Z')

  it('sends when there is an address, records failures, and says when no email API is set up', async () => {
    const ok = async () => {}
    const broken = async () => {
      throw new Error('401')
    }
    const to = { name: 'Mẹ', email: 'me@example.com' }
    expect(await sendGiftEmail({ ...base, recipient: to }, ok, now)).toEqual({ to: 'me@example.com', status: 'sent', at: now.toISOString() })
    expect((await sendGiftEmail({ ...base, recipient: to }, broken, now))?.status).toBe('failed')
    expect((await sendGiftEmail({ ...base, recipient: to }, undefined, now))?.status).toBe('not_configured')
    expect(await sendGiftEmail({ ...base, recipient: { name: 'Ba' } }, ok, now)).toBeUndefined()
  })

  it('checks addresses', () => {
    expect(isEmail('ngoc.tran@gmail.com')).toBe(true)
    expect(isEmail('ngoc@gmail')).toBe(false)
    expect(isEmail('a b@c.com')).toBe(false)
  })
})
