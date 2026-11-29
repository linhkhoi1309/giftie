import { describe, expect, it } from 'vitest'
import { pickThemeBackground, themeFor } from './cardTheme'

describe('themeFor', () => {
  it('reads the theme from the words, with or without accents', () => {
    expect(themeFor('Gửi lì xì cho cháu', 'other')).toBe('tet')
    expect(themeFor('chuc mung nam moi', 'birthday')).toBe('tet')
    expect(themeFor('Kỷ niệm 1 năm yêu nhau', 'other')).toBe('wedding')
    expect(themeFor('Quà 20/11 cho cô giáo', 'other')).toBe('teacher')
    expect(themeFor('Cảm ơn chị đã giúp đỡ', 'birthday')).toBe('thanks')
  })

  it('falls back to the occasion when nothing matches or two themes tie', () => {
    expect(themeFor('Quà cho mẹ', 'women_day')).toBe('women')
    expect(themeFor('', 'tet')).toBe('tet')
    expect(themeFor('sinh nhật người yêu', 'birthday')).toBe('birthday') // birthday 1 : love 1 → occasion
    expect(themeFor('Tet', 'other')).toBe('tet')
    expect(themeFor('vợ chồng hạnh phúc trăm năm', 'birthday')).toBe('wedding')
    expect(themeFor('Tetris', 'birthday')).toBe('birthday') // whole words only
  })
})

describe('pickThemeBackground', () => {
  it('picks one of the theme’s 4 layouts, never the current one', () => {
    expect(pickThemeBackground('tet', undefined, () => 0)).toBe('tet-corners')
    expect(pickThemeBackground('tet', 'tet-corners', () => 0)).toBe('tet-band')
    expect(pickThemeBackground('wedding', 'wedding-bold', () => 0.99)).toBe('wedding-pattern')
  })
})
