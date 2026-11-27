import { toBlob } from 'html-to-image'
import { CARD_HEIGHT, CARD_WIDTH } from './cardTemplates'

const EXPORT_WIDTH = CARD_WIDTH * 2 // 1600×2000 PNG, sharp on any phone
const EXPORT_HEIGHT = CARD_HEIGHT * 2

// Safari often draws the background <img> blank on the first pass, so it gets a throwaway warm-up render.
const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent)

// Renders a CardRenderer node (pass its ref) to a PNG. Fonts are self-hosted (src/fonts.ts), so they embed.
export async function cardToPng(node: HTMLElement): Promise<Blob> {
  // Fixed canvas size: a pixelRatio from the on-screen width rounds to e.g. 1600×2006
  const options = { pixelRatio: 1, canvasWidth: EXPORT_WIDTH, canvasHeight: EXPORT_HEIGHT, cacheBust: false }
  if (isSafari) await toBlob(node, options)
  const blob = await toBlob(node, options)
  if (!blob) throw new Error('card render failed')
  return blob
}

// Phones get the share sheet ("Save image" to Photos, or send on Zalo); desktops download the file.
export async function saveCardImage(node: HTMLElement, fileName = 'giftie-card.png'): Promise<void> {
  const blob = await cardToPng(node)
  const file = new File([blob], fileName, { type: 'image/png' })
  const touch = window.matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (err) {
      if ((err as Error).name === 'AbortError') return // user closed the share sheet
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
