import { useCallback, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { CARD_HEIGHT, CARD_WIDTH, findTemplate } from '../../lib/cardTemplates'
import type { CardStyle } from '../../shared/contracts'

interface CardRendererProps {
  templateId: string
  message: string
  style?: CardStyle
  greeting?: string // "Gửi Mẹ yêu" line above the message
  fromNames?: string[]
  placeholder?: string // shown faded while the message is empty (Card studio)
  className?: string
  ref?: Ref<HTMLDivElement> // the node to pass to saveCardImage()
}

const POEM_STYLES: CardStyle[] = ['luc_bat', 'verse_4', 'verse_5', 'cau_doi']

// Font sizes are in cqw (% of the card width), so the card looks identical as a chat thumbnail, a full-screen
// public card and an exported PNG. The message shrinks from MAX to MIN until it fits the template's safe area.
const MAX_SIZE = 8
const MIN_SIZE = 2.4

const pct = (v: number, of: number) => `${(v / of) * 100}%`

// HTML/CSS card (PLAN.md §2: sharp Vietnamese text, no text inside generated images): template background + text
// overlay in the template's safe area. Used by CardPreview, the Card studio, OrderDetail and /c/:slug.
export function CardRenderer({
  templateId,
  message,
  style = 'wishes',
  greeting,
  fromNames = [],
  placeholder,
  className = '',
  ref,
}: CardRendererProps) {
  const t = findTemplate(templateId)
  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLParagraphElement>(null)
  const [size, setSize] = useState(MAX_SIZE)
  const poem = POEM_STYLES.includes(style)
  const serif = poem || style === 'formal'
  const shown = message.trim() || placeholder || ''

  // Binary search for the largest size that fits (DOM writes + reads, ~8 rounds, all before paint)
  const fit = useCallback(() => {
    const box = boxRef.current
    const text = textRef.current
    if (!box || !text || box.clientWidth === 0) return
    const fits = (s: number) => {
      text.style.fontSize = `${s}cqw`
      return text.offsetHeight <= box.clientHeight && text.scrollWidth <= box.clientWidth + 1
    }
    let lo = MIN_SIZE
    let hi = MAX_SIZE
    if (fits(hi)) lo = hi
    else
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2
        if (fits(mid)) lo = mid
        else hi = mid
      }
    text.style.fontSize = `${lo}cqw`
    setSize(lo)
  }, [])

  useLayoutEffect(fit, [fit, shown, poem, serif, greeting, fromNames.length, t.id])

  // Refit once the fonts arrive (fallback fonts have other metrics) and when the card first gets a width (sheets)
  useLayoutEffect(() => {
    let cancelled = false
    void document.fonts?.ready.then(() => !cancelled && fit())
    const box = boxRef.current
    const observer = new ResizeObserver(() => fit())
    if (box) observer.observe(box)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [fit])

  const from = fromNames.join(', ')

  return (
    <div
      ref={ref}
      className={`relative w-full overflow-hidden [container-type:inline-size] ${className}`}
      style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
    >
      <img src={t.url} alt="" draggable={false} className="absolute inset-0 size-full select-none" />
      <div
        className="absolute flex flex-col"
        style={{
          left: pct(t.safeArea.x, CARD_WIDTH),
          top: pct(t.safeArea.y, CARD_HEIGHT),
          width: pct(t.safeArea.width, CARD_WIDTH),
          height: pct(t.safeArea.height, CARD_HEIGHT),
          color: t.textColor,
        }}
      >
        {greeting && (
          <p
            className="mb-[2.5cqw] shrink-0 text-center font-serif text-[5.2cqw] leading-tight font-semibold italic"
            style={{ color: t.accentColor }}
          >
            {greeting}
          </p>
        )}
        <div ref={boxRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          <p
            ref={textRef}
            className={`text-center break-words ${poem ? 'whitespace-pre' : 'whitespace-pre-line'} ${
              serif ? 'font-serif' : 'font-sans font-medium'
            } ${poem ? 'italic' : ''} ${message.trim() ? '' : 'opacity-40'}`}
            style={{ fontSize: `${size}cqw`, lineHeight: poem ? 1.6 : 1.45 }}
          >
            {shown}
          </p>
        </div>
        {from && (
          <p
            className="mt-[2.5cqw] shrink-0 text-center font-serif text-[4.2cqw] font-semibold italic"
            style={{ color: t.accentColor }}
          >
            — {from}
          </p>
        )}
      </div>
    </div>
  )
}
