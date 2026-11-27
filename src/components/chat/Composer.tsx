import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { features } from '../../features'
import { useSpeechInput } from '../../lib/useSpeechInput'

// Message input at the bottom of the chat: context chips above, auto-growing text box, send button.
// Enter sends, Shift+Enter adds a line. 🎤 (P2) dictates into the box where the browser supports speech.
export function Composer({
  onSend,
  disabled,
  initialText = '',
  chips,
}: {
  onSend: (text: string) => void
  disabled?: boolean
  initialText?: string
  chips?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const [text, setText] = useState(initialText)
  // Voice (P2): what was typed before the mic started stays, the transcript is appended live
  const typedBefore = useRef('')
  const voice = useSpeechInput(i18n.language, (heard) =>
    setText(typedBefore.current ? `${typedBefore.current} ${heard}` : heard),
  )
  const showMic = features.voiceInput && voice.supported
  // A new deep link while the Agent is already open replaces the text; removing the chip ('' ) keeps what was typed
  const [lastInitial, setLastInitial] = useState(initialText)
  if (initialText !== lastInitial) {
    setLastInitial(initialText)
    if (initialText) setText(initialText)
  }
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
    el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden'
  }, [text])

  const submit = () => {
    if (disabled || !text.trim()) return
    if (voice.listening) voice.stop()
    onSend(text)
    setText('')
  }

  return (
    <div className="pb-safe border-t border-line bg-surface px-3 pt-2 pb-2">
      {chips && <div className="mb-2 flex flex-wrap gap-2">{chips}</div>}
      {voice.error && (
        <p role="alert" className="mb-1.5 px-2 text-xs text-danger">
          {t(`agent.voiceError.${voice.error}`)}
        </p>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          autoFocus // DESIGN.md §4.2: "Ask Giftie" opens the Agent with the keyboard up
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={voice.listening ? t('agent.listening') : t('agent.placeholder')}
          aria-label={t('agent.placeholder')}
          className="max-h-[120px] min-h-11 flex-1 resize-none rounded-3xl border border-line bg-canvas px-4 py-2.5 text-[16px] outline-none focus:border-brand"
        />
        {showMic && (
          <button
            type="button"
            onClick={() => {
              if (voice.listening) voice.stop()
              else {
                typedBefore.current = text.trim()
                voice.start()
              }
            }}
            disabled={disabled}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? t('agent.voiceStop') : t('agent.voiceStart')}
            className={`grid size-11 shrink-0 place-items-center rounded-full text-lg disabled:opacity-50 ${
              voice.listening ? 'animate-pulse bg-danger text-white' : 'bg-canvas text-ink'
            }`}
          >
            🎤
          </button>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={disabled || !text.trim()}
          aria-label={t('agent.send')}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:bg-line disabled:text-muted"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
          </svg>
        </button>
      </div>
    </div>
  )
}
