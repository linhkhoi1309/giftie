// "Hoa hồng Đà Lạt" → "hoa hong da lat": search that works with or without Vietnamese accents
export const fold = (s: string | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
