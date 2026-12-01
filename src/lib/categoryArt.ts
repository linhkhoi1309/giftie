import type { ProductCategory } from '../shared/contracts'

// Card art per category while the demo catalog has no product photos: an emoji on its own soft colour, so three
// suggestions side by side look different at a glance
export const CATEGORY_ART: Record<ProductCategory, { emoji: string; from: string; to: string }> = {
  flowers: { emoji: '💐', from: '#fde2ec', to: '#fff1f5' },
  cakes: { emoji: '🎂', from: '#fde7d6', to: '#fff6ee' },
  tea_coffee: { emoji: '🍵', from: '#e3f1dc', to: '#f6fbf2' },
  plants: { emoji: '🪴', from: '#dcefe4', to: '#f2faf5' },
  cosmetics: { emoji: '💄', from: '#f8e1f0', to: '#fdf2f9' },
  gadgets: { emoji: '🎧', from: '#e1e8f8', to: '#f3f6fd' },
  experiences: { emoji: '🎟️', from: '#ede3f8', to: '#f8f3fd' },
  egift: { emoji: '🎫', from: '#fff1cc', to: '#fffaeb' },
  fashion: { emoji: '🧣', from: '#f9e3dc', to: '#fdf4f0' },
  toys: { emoji: '🧸', from: '#fbecd2', to: '#fff8ec' },
}
