import index from '../assets/card-templates/templates.json'
import type { OccasionType } from '../shared/contracts'

// Card backgrounds from `npm run gen:templates` (6 occasions × 4 layouts, 800×1000 SVG).
export type CardTemplate = (typeof index.templates)[number] & { url: string }
export type TemplateOccasion = CardTemplate['occasion']

export const CARD_WIDTH = index.width
export const CARD_HEIGHT = index.height

const urls = import.meta.glob<string>('../assets/card-templates/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
})

export const cardTemplates: CardTemplate[] = index.templates.map((t) => ({
  ...t,
  url: urls[`../assets/card-templates/${t.file}`],
}))

export const templateOccasions = [...new Set(cardTemplates.map((t) => t.occasion))]

export const templatesFor = (occasion: string) => cardTemplates.filter((t) => t.occasion === occasion)

// Unknown ids (e.g. an AI background id before B4.9 ships) fall back to the first template.
export const findTemplate = (id: string): CardTemplate => cardTemplates.find((t) => t.id === id) ?? cardTemplates[0]

// Occasion types from the data model → template set
const byOccasionType: Record<OccasionType, TemplateOccasion> = {
  birthday: 'birthday',
  anniversary: 'wedding',
  wedding: 'wedding',
  women_day: 'women',
  teacher_day: 'teacher',
  tet: 'tet',
  farewell: 'thanks',
  thank_you: 'thanks',
  other: 'birthday',
}
export const defaultTemplateFor = (occasionType: OccasionType = 'other'): CardTemplate =>
  templatesFor(byOccasionType[occasionType])[0]
