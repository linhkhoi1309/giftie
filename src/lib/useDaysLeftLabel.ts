import { useTranslation } from 'react-i18next'

// "Hôm nay" / "Ngày mai" / "còn 5 ngày"
export function useDaysLeftLabel() {
  const { t } = useTranslation()
  return (days: number) => (days === 0 ? t('people.today') : days === 1 ? t('people.tomorrow') : t('people.inDays', { count: days }))
}
