// "Hoa hồng Đà Lạt" → "hoa hong da lat": search that works with or without Vietnamese accents
export const fold = (s: string | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()

// Same check as backend/shared/email.ts (SPEC §9.2 D7), since <input type="email"> allows domainless "a@b"
export const isValidEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120
