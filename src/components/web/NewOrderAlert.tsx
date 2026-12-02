import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useWaitingOrders } from '../../lib/partnerQueries'
import { Button } from './Web'

// New-order alert for the shop portal (SPEC §5.23): a manual shop has 30 minutes to accept, so an order must not wait
// unseen. The queue refreshes every 15 s on every page of the portal, also when the tab is in the background; a new
// order plays a short chime, the tab title shows the count ("(2) Kênh người bán"), and a banner on every page says
// how long the most urgent one has left.

const SOUND_KEY = 'giftie.partner.sound'

// Two short notes from the Web Audio API: no file to load, and it works once the page has had one click
function chime(ctx: AudioContext) {
  for (const [freq, at] of [
    [880, 0],
    [1320, 0.18],
  ]) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + at)
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.35)
    osc.connect(gain).connect(ctx.destination)
    osc.start(ctx.currentTime + at)
    osc.stop(ctx.currentTime + at + 0.4)
  }
}

const readSound = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
}

export function NewOrderAlert({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation()
  const { waiting, loaded } = useWaitingOrders()
  const [soundOn, setSoundOn] = useState(readSound)
  const [now, setNow] = useState(() => Date.now())
  const seen = useRef<Set<string> | null>(null)
  const audio = useRef<AudioContext | null>(null)

  // Browsers only allow sound after the user has interacted with the page: open the audio on the first click
  useEffect(() => {
    const unlock = () => {
      audio.current ??= new AudioContext()
      void audio.current.resume()
    }
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  // The countdown in the banner
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  // A chime for orders that weren't there before (not for the ones already waiting when the page opened)
  const ids = waiting.map((o) => o.id).join(',')
  useEffect(() => {
    if (!loaded) return
    const current = ids ? ids.split(',') : []
    if (seen.current === null) {
      seen.current = new Set(current)
      return
    }
    const fresh = current.filter((id) => !seen.current!.has(id))
    current.forEach((id) => seen.current!.add(id))
    if (fresh.length && soundOn && audio.current) chime(audio.current)
  }, [ids, loaded, soundOn])

  // "(2) Kênh người bán" in the browser tab while orders wait
  const count = waiting.length
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, '')
    document.title = count ? `(${count}) ${base}` : base
    return () => {
      document.title = document.title.replace(/^\(\d+\)\s*/, '')
    }
  }, [count])

  function toggleSound() {
    const next = !soundOn
    setSoundOn(next)
    try {
      localStorage.setItem(SOUND_KEY, next ? 'on' : 'off')
    } catch {
      // private mode: the choice lasts until the page closes
    }
    if (next) {
      audio.current ??= new AudioContext()
      void audio.current.resume().then(() => chime(audio.current!))
    }
  }

  const soundButton = (
    <Button tone="ghost" onClick={toggleSound} aria-pressed={soundOn}>
      {soundOn ? `🔔 ${t('partner.alert.soundOn')}` : `🔕 ${t('partner.alert.soundOff')}`}
    </Button>
  )
  if (!count) return <div className="flex justify-end">{soundButton}</div>

  const first = waiting[0]
  const minutes = first.acceptBy ? Math.max(0, Math.ceil((Date.parse(first.acceptBy) - now) / 60_000)) : undefined
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning/40 bg-warning-soft p-4">
      <span className="text-2xl" aria-hidden>
        🔔
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">{t('partner.alert.waiting', { count })}</p>
        {minutes !== undefined && (
          <p className={minutes <= 10 ? 'font-semibold text-danger' : 'text-muted'}>{t('partner.alert.timeLeft', { count: minutes })}</p>
        )}
      </div>
      <Button tone="brand" onClick={onOpen}>
        {t('partner.alert.open')}
      </Button>
      {soundButton}
    </div>
  )
}
