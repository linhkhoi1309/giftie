import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import vi from './vi.json'
import en from './en.json'

const saved = (() => {
  try {
    return localStorage.getItem('lang')
  } catch {
    return null
  }
})()

i18n.use(initReactI18next).init({
  resources: { vi: { translation: vi }, en: { translation: en } },
  lng: saved ?? 'vi',
  fallbackLng: 'vi',
  interpolation: { escapeValue: false },
})

export const setLanguage = (lang: 'vi' | 'en') => {
  i18n.changeLanguage(lang)
  try {
    localStorage.setItem('lang', lang)
  } catch {
    // storage unavailable (private mode); language resets on reload
  }
}

export default i18n
