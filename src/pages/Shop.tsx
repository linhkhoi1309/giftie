import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { ProductThumb, ProductTile } from '../components/shop/ProductTile'
import { EmptyState, ErrorState, SkeletonList } from '../components/shell/States'
import { PageHeader } from '../components/shell/TopBar'
import { api } from '../lib/api'
import { fold } from '../lib/text'
import { formatVnd, formatVndShort } from '../lib/format'
import type { ProductCategory, Voucher } from '../shared/contracts'

export const useShop = () => useQuery({ queryKey: ['shop'], queryFn: () => api('GET /shop'), staleTime: 60_000 })

const dealText = (v: Voucher, freeShip: string) =>
  v.type === 'percent' ? `−${v.value}%` : v.type === 'free_ship' ? freeShip : `−${formatVndShort(v.value)}`

// The Shop tab: partner shops, today's deals and a search over every product, for buying without the assistant
export default function ShopPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const shop = useShop()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ProductCategory | null>(null)

  if (shop.isPending)
    return (
      <>
        <PageHeader title={t('shop.title')} />
        <div className="p-4">
          <SkeletonList rows={5} />
        </div>
      </>
    )
  if (shop.isError)
    return (
      <>
        <PageHeader title={t('shop.title')} />
        <ErrorState onRetry={() => void shop.refetch()} />
      </>
    )

  const { shops, deals, products } = shop.data
  const categories = [...new Set(products.map((p) => p.category))]
  const q = fold(query.trim())
  const browsing = q || category
  const found = products.filter(
    (p) =>
      (!category || p.category === category) &&
      (!q || [p.name, p.shopName, p.description, ...p.tags].some((x) => fold(x).includes(q))),
  )
  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-muted'}`

  return (
    <>
      <PageHeader title={t('shop.title')} />
      <div className="flex flex-col gap-5 p-4">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('shop.search')}
          aria-label={t('shop.search')}
          className="h-11 rounded-full border border-line bg-surface px-4 text-sm"
        />

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('shop.categories')}>
          <button type="button" className={chip(!category)} onClick={() => setCategory(null)}>
            {t('shop.all')}
          </button>
          {categories.map((c) => (
            <button key={c} type="button" className={chip(category === c)} onClick={() => setCategory(category === c ? null : c)}>
              {t(`categories.${c}`)}
            </button>
          ))}
        </div>

        {!browsing && deals.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">🏷️ {t('shop.deals')}</h2>
            <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {deals.map((v) => (
                <div
                  key={v.id}
                  className={`flex w-56 shrink-0 flex-col gap-1 rounded-[var(--radius-card)] border border-dashed p-3 ${v.state === 'usable' ? 'border-brand/40 bg-brand-soft' : 'border-line bg-canvas opacity-60'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-lg font-bold ${v.state === 'usable' ? 'text-brand' : 'text-muted'}`}>{dealText(v, t('shop.freeShip'))}</span>
                    {v.state === 'used' && <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted">{t('shop.used')}</span>}
                  </span>
                  <span className="line-clamp-2 text-xs">{v.title}</span>
                  <span className="mt-auto text-[11px] text-muted">
                    {v.scope.merchant ?? t('shop.allShops')}
                    {v.minSpend ? ` · ${t('shop.minSpend', { amount: formatVndShort(v.minSpend) })}` : ''}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted">{t('shop.dealsAuto')}</p>
          </section>
        )}

        {browsing ? (
          found.length ? (
            <div className="grid grid-cols-2 gap-3">
              {found.map((p) => (
                <ProductTile key={p.id} product={p} shopName={p.shopName} onOpen={() => navigate(`/shop/${p.partnerId}?product=${p.id}`)} />
              ))}
            </div>
          ) : (
            <EmptyState icon="🔍" title={t('shop.noResults')} />
          )
        ) : (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">🏪 {t('shop.shops', { count: shops.length })}</h2>
            <ul className="flex flex-col gap-3">
              {shops.map((s) => {
                const sample = products.find((p) => p.partnerId === s.id)
                return (
                  <li key={s.id}>
                    <Link to={`/shop/${s.id}`} className="flex overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card">
                      {sample && (
                        <span className="w-24 shrink-0">
                          <ProductThumb product={sample} className="h-full min-h-24" />
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-1 p-3">
                        <span className="font-semibold">{s.name}</span>
                        <span className="text-xs text-muted">
                          {s.categories.map((c) => t(`categories.${c}`)).join(' · ')} ·{' '}
                          {t('shop.products', { count: s.productCount })}
                        </span>
                        <span className="text-xs text-muted">
                          {s.areas.length ? `🚚 ${s.areas.map((a) => t(`people.areas.${a}`)).join(', ')}` : `🎫 ${t('shop.eGift')}`}
                          {s.printsCards ? ` · 🖨️ ${t('shop.printsCards')}` : ''}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold">{t('shop.from', { amount: formatVnd(s.minPrice) })}</span>
                          {s.deals.map((d) => (
                            <span key={d} className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand">
                              🏷️ {d}
                            </span>
                          ))}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  )
}
