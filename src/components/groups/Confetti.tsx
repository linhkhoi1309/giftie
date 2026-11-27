import { useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

const COLORS = ['#a50064', '#ff6b6b', '#ffd166', '#4ecdc4', '#7b61ff', '#15803d']

function burst(pieces: number) {
  return Array.from({ length: pieces }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * 0.6,
    duration: 1.8 + Math.random() * 1.4,
    dx: `${(Math.random() - 0.5) * 160}px`,
    rot: `${Math.random() * 720 - 360}deg`,
    color: COLORS[i % COLORS.length],
    w: 6 + Math.random() * 6,
    round: Math.random() < 0.3,
  }))
}

// A one-shot confetti burst (DESIGN.md §7: "confetti on 100% group fund"). Mount it when the moment happens and
// unmount it after ~3 s. Skipped entirely under prefers-reduced-motion.
export function Confetti({ pieces = 70 }: { pieces?: number }) {
  const [bits] = useState(() => burst(pieces)) // random layout, fixed for this burst
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden>
      {bits.map((b, i) => (
        <span
          key={i}
          className="absolute top-[-20px] block"
          style={
            {
              left: `${b.left}%`,
              width: b.w,
              height: b.round ? b.w : b.w * 1.6,
              background: b.color,
              borderRadius: b.round ? '50%' : 2,
              animation: `confetti-fall ${b.duration}s cubic-bezier(.25,.6,.4,1) ${b.delay}s forwards`,
              '--dx': b.dx,
              '--rot': b.rot,
            } as CSSProperties
          }
        />
      ))}
    </div>,
    document.body,
  )
}
