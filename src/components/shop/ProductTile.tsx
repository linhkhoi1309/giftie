import { useTranslation } from 'react-i18next'
import { CATEGORY_ART } from '../../lib/categoryArt'
import { formatVnd } from '../../lib/format'
import type { Product } from '../../shared/contracts'

export function ProductThumb({ product, className = 'h-28' }: { product: Pick<Product, 'imageUrl' | 'category'>; className?: string }) {
  if (product.imageUrl) return <img src={product.imageUrl} alt="" loading="lazy" className={`w-full object-cover ${className}`} />
  const art = CATEGORY_ART[product.category]
  return (
    <div
      className={`grid w-full place-items-center text-4xl ${className}`}
      style={{ background: `linear-gradient(135deg, ${art?.from ?? '#fde2ec'}, ${art?.to ?? '#fde7d6'})` }}
      aria-hidden
    >
      {art?.emoji ?? '🎁'}
    </div>
  )
}

// One product in a shop grid: picture, name, shop, price, and a low-stock or e-gift note
export function ProductTile({ product, shopName, onOpen }: { product: Product; shopName?: string; onOpen: () => void }) {
  const { t } = useTranslation()
  const low = product.stock !== undefined && product.stock <= 3
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col overflow-hidden rounded-[var(--radius-card)] bg-surface text-left shadow-card"
    >
      <ProductThumb product={product} />
      <span className="flex flex-1 flex-col gap-0.5 p-3">
        <span className="line-clamp-2 text-sm font-semibold">{product.name}</span>
        {shopName && <span className="truncate text-xs text-muted">{shopName}</span>}
        <span className="mt-auto pt-1 text-sm font-bold text-brand tabular-nums">{formatVnd(product.price)}</span>
        {product.stock === 0 ? (
          <span className="text-xs text-danger">{t('shop.soldOut')}</span>
        ) : low ? (
          <span className="text-xs text-warning">{t('shop.left', { count: product.stock })}</span>
        ) : !product.deliveryAreas.length ? (
          <span className="text-xs text-muted">🎫 {t('shop.eGift')}</span>
        ) : null}
      </span>
    </button>
  )
}
