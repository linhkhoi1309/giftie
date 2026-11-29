import { useTranslation } from 'react-i18next'
import { formatVnd } from '../../lib/format'
import type { GiftOption, ProductCategory } from '../../shared/contracts'

// Card art per category while the demo catalog has no product photos: an emoji on its own soft colour, so three
// suggestions side by side look different at a glance
const CATEGORY_ART: Record<ProductCategory, { emoji: string; from: string; to: string }> = {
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

function Thumb({ option }: { option: GiftOption }) {
  if (option.imageUrl)
    return <img src={option.imageUrl} alt="" loading="lazy" className="h-32 w-full rounded-t-[var(--radius-card)] object-cover" />
  const art = option.category ? CATEGORY_ART[option.category] : undefined
  return (
    <div
      className="grid h-32 place-items-center rounded-t-[var(--radius-card)] text-5xl"
      style={{ background: `linear-gradient(135deg, ${art?.from ?? '#fde2ec'}, ${art?.to ?? '#fde7d6'})` }}
      aria-hidden
    >
      {art?.emoji ?? '🎁'}
    </div>
  )
}

// One gift suggestion (DESIGN.md §4.3): image, name, merchant, price, "why" line, Choose / More like this.
export function GiftOptionCard({
  option,
  disabled,
  onSend,
}: {
  option: GiftOption
  disabled?: boolean
  onSend: (text: string) => void
}) {
  const { t } = useTranslation()
  return (
    <article className="flex w-[240px] shrink-0 snap-start flex-col rounded-[var(--radius-card)] bg-surface shadow-card">
      <Thumb option={option} />
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[15px] leading-snug font-semibold">{option.name}</h3>
          {option.eGift && (
            <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
              {t('agent.eGift')}
            </span>
          )}
        </div>
        <p className="text-xs text-muted">{option.merchant}</p>
        <p className="text-[15px] font-bold text-brand">{formatVnd(option.price)}</p>
        <p className="text-xs text-ink/80">
          <span className="font-medium">{t('agent.why')}</span> {option.why}
        </p>
        <div className="mt-auto flex gap-2 pt-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSend(t('agent.choose', { name: option.name }))}
            className="h-11 flex-1 rounded-full bg-brand text-sm font-semibold text-white disabled:opacity-50"
          >
            {t('agent.chooseShort')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSend(t('agent.moreLike', { name: option.name }))}
            className="h-11 flex-1 rounded-full border border-line text-sm font-medium disabled:opacity-50"
          >
            {t('agent.moreLikeShort')}
          </button>
        </div>
      </div>
    </article>
  )
}

export function GiftOptions({ options, disabled, onSend }: { options: GiftOption[]; disabled?: boolean; onSend: (text: string) => void }) {
  return (
    <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
      {options.map((o) => (
        <GiftOptionCard key={o.productId} option={o} disabled={disabled} onSend={onSend} />
      ))}
    </div>
  )
}
