import { describe, expect, it } from 'vitest'
import { coerce, validate, type ObjectSchema } from './schema'

const search: ObjectSchema = {
  type: 'object',
  properties: {
    budgetMax: { type: 'integer', minimum: 0 },
    category: { type: 'string', enum: ['flowers', 'tea_coffee'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 3 },
    eGiftOnly: { type: 'boolean' },
  },
  required: ['budgetMax'],
}

describe('validate', () => {
  it('accepts a good call and ignores null optionals', () => {
    expect(validate(search, { budgetMax: 500_000, category: 'tea_coffee', tags: ['trà'], eGiftOnly: null })).toEqual([])
  })

  it('reports missing, wrong-typed, out-of-enum and unknown fields', () => {
    expect(validate(search, { category: 'cars', tags: ['a', 2], budget: 1 })).toEqual([
      'input.budgetMax: required',
      'input.category: must be one of flowers, tea_coffee',
      'input.tags[1]: expected string',
      'input.budget: unknown property',
    ])
    expect(validate(search, { budgetMax: -1 })).toEqual(['input.budgetMax: must be ≥ 0'])
    expect(validate(search, { budgetMax: 1.5 })).toEqual(['input.budgetMax: expected integer'])
    expect(validate(search, 'x')).toEqual(['input: expected object'])
  })
})

describe('coerce', () => {
  it('fixes numbers sent as strings and objects sent as JSON', () => {
    expect(coerce(search, { budgetMax: '500.000₫', eGiftOnly: 'true' })).toEqual({
      budgetMax: 500_000,
      eGiftOnly: true,
    })
    expect(coerce(search, '{"budgetMax":"300000","tags":"[\\"trà\\"]"}')).toEqual({ budgetMax: 300_000, tags: ['trà'] })
  })

  it('leaves values it can’t fix for validate to report', () => {
    const v = coerce(search, { budgetMax: 'khoảng 500k' })
    expect(validate(search, v)).toEqual(['input.budgetMax: expected integer'])
  })
})
