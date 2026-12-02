import { isRealDate } from '../../src/lib/dates'
import { badRequest } from './http'

// Tiny request validators: each returns the typed value or throws 400. Fields not read are dropped, so a client
// can't set server-owned fields (walletBalance, timeOffsetDays, …) by sending them.

export function obj(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Expected a JSON object')
  return body as Record<string, unknown>
}

export function str(v: unknown, name: string, max = 500): string {
  if (typeof v !== 'string' || !v.trim()) throw badRequest(`${name} must be a non-empty string`)
  if (v.length > max) throw badRequest(`${name} is longer than ${max} characters`)
  return v.trim()
}

export function optStr(v: unknown, name: string, max = 500): string | undefined {
  return v === undefined || v === null || v === '' ? undefined : str(v, name, max)
}

export function int(v: unknown, name: string, min = 0, max = 1_000_000_000): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    throw badRequest(`${name} must be an integer between ${min} and ${max}`)
  return v
}

export function optInt(v: unknown, name: string, min?: number, max?: number): number | undefined {
  return v === undefined ? undefined : int(v, name, min, max)
}

export function optBool(v: unknown, name: string): boolean | undefined {
  if (v === undefined) return undefined
  if (typeof v !== 'boolean') throw badRequest(`${name} must be true or false`)
  return v
}

export function oneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T))
    throw badRequest(`${name} must be one of ${allowed.join(', ')}`)
  return v as T
}

export function optOneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T | undefined {
  return v === undefined ? undefined : oneOf(v, name, allowed)
}

export function strArray(v: unknown, name: string, maxItems = 20, max = 200): string[] {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > maxItems) throw badRequest(`${name} must be a list of at most ${maxItems}`)
  return v.map((x, i) => str(x, `${name}[${i}]`, max))
}

export function isoDate(v: unknown, name: string): string {
  const s = str(v, name, 10)
  if (!isRealDate(s))
    throw badRequest(`${name} must be a date like 2026-11-28`)
  return s
}

export function optIsoDate(v: unknown, name: string): string | undefined {
  return v === undefined || v === null || v === '' ? undefined : isoDate(v, name)
}
