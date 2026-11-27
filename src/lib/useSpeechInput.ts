import { useCallback, useEffect, useRef, useState } from 'react'

// Web Speech API (Chrome, Edge, Safari 14.5+; not Firefox). Not in TypeScript's DOM lib, so the bits we use:
interface SpeechResultList {
  length: number
  [i: number]: { isFinal: boolean; 0: { transcript: string } }
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { resultIndex: number; results: SpeechResultList }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
}
type RecognitionCtor = new () => Recognition

const Ctor: RecognitionCtor | undefined =
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition)

export const speechSupported = !!Ctor

export type SpeechError = 'not-allowed' | 'no-speech' | 'other'

// Voice input for the chat (DESIGN.md §4.3, P2 🎤). `onTranscript` gets everything heard so far in this session
// (interim words included), so the caller can show it live and keep the final text.
export function useSpeechInput(lang: string, onTranscript: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<SpeechError | null>(null)
  const rec = useRef<Recognition | null>(null)
  const cb = useRef(onTranscript)
  useEffect(() => {
    cb.current = onTranscript
  })

  useEffect(() => () => rec.current?.abort(), [])

  const start = useCallback(() => {
    if (!Ctor || rec.current) return
    const r = new Ctor()
    r.lang = lang === 'en' ? 'en-US' : 'vi-VN'
    r.interimResults = true
    r.continuous = true
    r.onresult = (e) => {
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript
      cb.current(text.trim())
    }
    r.onerror = (e) =>
      setError(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'not-allowed'
          : e.error === 'no-speech'
            ? 'no-speech'
            : 'other',
      )
    r.onend = () => {
      rec.current = null
      setListening(false)
    }
    setError(null)
    rec.current = r
    r.start()
    setListening(true)
  }, [lang])

  const stop = useCallback(() => rec.current?.stop(), [])

  return { supported: speechSupported, listening, error, start, stop }
}
