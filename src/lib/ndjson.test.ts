import { describe, expect, it } from 'vitest'
import { createNdjsonParser } from './ndjson'

describe('createNdjsonParser', () => {
  it('parses complete lines and keeps a partial line for the next chunk', () => {
    const p = createNdjsonParser<{ n: number }>()
    expect(p.push('{"n":1}\n{"n"')).toEqual([{ n: 1 }])
    expect(p.push(':2}\n')).toEqual([{ n: 2 }])
  })

  it('handles a chunk split inside a multi-byte-safe string and blank lines', () => {
    const p = createNdjsonParser<{ t: string }>()
    expect(p.push('{"t":"Sinh nh')).toEqual([])
    expect(p.push('ật mẹ"}\n\n')).toEqual([{ t: 'Sinh nhật mẹ' }])
  })

  it('flushes a last line without a trailing newline', () => {
    const p = createNdjsonParser<{ done: boolean }>()
    expect(p.push('{"done":true}')).toEqual([])
    expect(p.flush()).toEqual([{ done: true }])
    expect(p.flush()).toEqual([])
  })
})
