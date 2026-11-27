import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

interface SheetProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode // stays pinned at the bottom (primary action)
}

// Tall bottom sheet over the app column (DESIGN.md §4.4/4.5): backdrop tap or Escape closes it.
export function Sheet({ open, onClose, title, children, footer }: SheetProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  // Parents pass inline arrows; reading it through a ref keeps the effect below from re-running (and re-focusing
  // the panel, which would steal focus from e.g. the PIN input) on every parent render.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    // Focus the panel unless something inside already took focus (autoFocus fields)
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 animate-[fade-in_200ms_ease-out] bg-ink/40" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full max-w-[430px] animate-[sheet-up_260ms_cubic-bezier(.2,.8,.2,1)] flex-col rounded-t-3xl bg-surface outline-none"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line" aria-hidden />
        <header className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-2">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('sheet.close')}
            className="grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none text-muted hover:bg-canvas"
          >
            ×
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        {footer && (
          <div
            className="shrink-0 border-t border-line px-4 pt-3"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
