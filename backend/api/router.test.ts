import { describe, expect, it } from 'vitest'
import { isPublicPath, match } from './router'

const routes = [
  'GET /me',
  'GET /orders/:id',
  'POST /orders/:id/approve',
  'GET /orders/export',
  'DELETE /recipients/:id/memories/:memoryId',
]

describe('match', () => {
  it('matches static and param routes by method', () => {
    expect(match(routes, 'GET', '/me')).toEqual({ route: 'GET /me', params: {} })
    expect(match(routes, 'POST', '/orders/o%201/approve')).toEqual({
      route: 'POST /orders/:id/approve',
      params: { id: 'o 1' },
    })
    expect(match(routes, 'POST', '/me')).toBeUndefined()
    expect(match(routes, 'GET', '/orders')).toBeUndefined()
  })

  it('prefers static segments and reads several params', () => {
    expect(match(routes, 'GET', '/orders/export')?.route).toBe('GET /orders/export')
    expect(match(routes, 'DELETE', '/recipients/r-me/memories/m2')?.params).toEqual({ id: 'r-me', memoryId: 'm2' })
  })

  it('ignores a trailing slash and rejects bad encodings', () => {
    expect(match(routes, 'GET', '/me/')?.route).toBe('GET /me')
    expect(match(routes, 'GET', '/orders/%E0%A4%A')).toBeUndefined()
  })
})

describe('isPublicPath', () => {
  it('only opens health, public and MoMo callback paths', () => {
    expect(isPublicPath('/health')).toBe(true)
    expect(isPublicPath('/public/cards/demo')).toBe(true)
    expect(isPublicPath('/momo/ipn')).toBe(true)
    expect(isPublicPath('/publicity')).toBe(false)
    expect(isPublicPath('/me')).toBe(false)
  })
})
