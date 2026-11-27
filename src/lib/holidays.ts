import type { OccasionType } from '../shared/contracts'

// Gifting days everyone in Vietnam shares, shown on the Calendar next to personal occasions.
// Fixed-date days repeat yearly; Tết follows the lunar calendar, so its dates are listed per year.
export interface Holiday {
  id: string
  date: string // a representative date; fixed ones are matched by day + month each year
  recurring: boolean
  type: OccasionType
  titleKey: string // i18n key under holidays.*
}

export const holidays: Holiday[] = [
  { id: 'h-valentine', date: '2000-02-14', recurring: true, type: 'anniversary', titleKey: 'valentine' },
  { id: 'h-women-intl', date: '2000-03-08', recurring: true, type: 'women_day', titleKey: 'womenIntl' },
  { id: 'h-children', date: '2000-06-01', recurring: true, type: 'other', titleKey: 'children' },
  { id: 'h-women-vn', date: '2000-10-20', recurring: true, type: 'women_day', titleKey: 'womenVn' },
  { id: 'h-teachers', date: '2000-11-20', recurring: true, type: 'teacher_day', titleKey: 'teachers' },
  { id: 'h-christmas', date: '2000-12-24', recurring: true, type: 'other', titleKey: 'christmas' },
  // Mùng 1 Tết (Lunar New Year)
  { id: 'h-tet-2026', date: '2026-02-17', recurring: false, type: 'tet', titleKey: 'tet' },
  { id: 'h-tet-2027', date: '2027-02-06', recurring: false, type: 'tet', titleKey: 'tet' },
  { id: 'h-tet-2028', date: '2028-01-26', recurring: false, type: 'tet', titleKey: 'tet' },
]
