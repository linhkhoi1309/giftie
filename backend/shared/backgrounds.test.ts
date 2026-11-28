import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SET_FOR, THEMES, pickBackground, type AiBackground } from '../../src/lib/backgrounds'

const library: AiBackground[] = Object.values(SET_FOR).flatMap((set) =>
  THEMES.map((t) => ({ id: `${set}-${t.theme}`, set, theme: t.theme, tags: t.tags })),
)

describe('AI background library (B4.9)', () => {
  it('picks the theme matching most of the person’s interests, for the occasion’s set', () => {
    expect(pickBackground(library, 'birthday', ['trà sen', 'trồng lan', 'cải lương'])?.id).toMatch(/^birthday-(tea|flowers|music)$/)
    expect(pickBackground(library, 'teacher_day', ['Sách', 'đọc báo'])?.id).toBe('teacher-books')
    expect(pickBackground(library, 'anniversary', ['matcha', 'chụp ảnh film', 'phim Hàn'])?.id).toBe('wedding-travel')
    expect(pickBackground(library, 'tet', ['xe máy'])).toBeUndefined()
  })

  it('has a pattern template for every set, and the generator uses the same themes', () => {
    for (const set of new Set(Object.values(SET_FOR)))
      expect(existsSync(`src/assets/card-templates/${set}-pattern.svg`)).toBe(true)
    const script = readFileSync('scripts/gen-backgrounds.mjs', 'utf8')
    const ids = [...script.matchAll(/^\s+\['(\w+)', '/gm)].map((m) => m[1])
    expect(ids).toEqual(THEMES.map((t) => t.theme))
  })
})
