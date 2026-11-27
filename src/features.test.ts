import { describe, expect, it } from 'vitest'
import { features, isEnabled } from './features'

describe('features', () => {
  it('reports each flag', () => {
    for (const name of Object.keys(features) as (keyof typeof features)[]) {
      expect(isEnabled(name)).toBe(features[name])
    }
  })
})
