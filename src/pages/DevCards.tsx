import { useRef, useState } from 'react'
import { CardRenderer } from '../components/card/CardRenderer'
import { saveCardImage } from '../lib/cardExport'
import { cardTemplates } from '../lib/cardTemplates'
import type { CardStyle } from '../shared/contracts'

const samples: { style: CardStyle; message: string }[] = [
  {
    style: 'luc_bat',
    message:
      'Mẹ ơi tóc đã pha sương\nCon xa vẫn nhớ con đường về quê\nChúc mẹ khoẻ mạnh mọi bề\nMỗi ngày an lạc tràn trề niềm vui',
  },
  {
    style: 'wishes',
    message:
      'Chúc mẹ tuổi mới thật nhiều sức khoẻ, luôn vui vẻ và cười thật nhiều. Cảm ơn mẹ vì đã luôn ở bên con, lo cho con từng bữa cơm, từng giấc ngủ. Con thương mẹ nhiều lắm!',
  },
  { style: 'funny', message: 'Sinh nhật vui vẻ nha, nhớ ăn bánh thay phần tui 🎂' },
  { style: 'cau_doi', message: 'Phúc như Đông Hải\nThọ tỷ Nam Sơn' },
  {
    style: 'formal',
    message: 'Kính chúc cô luôn mạnh khoẻ, hạnh phúc và thành công trên con đường sự nghiệp trồng người.',
  },
  { style: 'romantic', message: 'Two years of you, and every day still feels like the best one. Happy anniversary!' },
]

// Dev-only gallery (/dev/cards): every template × sample message, to check text fitting and PNG export.
export default function DevCardsPage() {
  const [message, setMessage] = useState('')
  const [style, setStyle] = useState<CardStyle>('wishes')
  const [saving, setSaving] = useState<string | null>(null)
  const refs = useRef(new Map<string, HTMLDivElement>())

  async function save(id: string) {
    const node = refs.current.get(id)
    if (!node) return
    setSaving(id)
    try {
      await saveCardImage(node, `${id}.png`)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="flex flex-col gap-4 bg-canvas p-4">
      <h1 className="text-xl font-bold">Card templates ({cardTemplates.length})</h1>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Override message for every card…"
        rows={3}
        className="rounded-xl border border-line bg-surface p-3"
      />
      <select
        value={style}
        onChange={(e) => setStyle(e.target.value as CardStyle)}
        className="h-11 rounded-xl border border-line bg-surface px-3"
      >
        {['wishes', 'luc_bat', 'cau_doi', 'funny', 'formal', 'romantic'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-3">
        {cardTemplates.map((t, i) => {
          const sample = samples[i % samples.length]
          return (
            <figure key={t.id} className="flex flex-col gap-1">
              <CardRenderer
                ref={(node) => {
                  if (node) refs.current.set(t.id, node)
                }}
                templateId={t.id}
                message={message || sample.message}
                style={message ? style : sample.style}
                greeting={i % 3 === 0 ? 'Gửi Mẹ yêu' : undefined}
                fromNames={['Khôi']}
                className="rounded-lg shadow-card"
              />
              <figcaption className="flex items-center justify-between text-xs text-muted">
                {t.id}
                <button type="button" onClick={() => void save(t.id)} className="font-semibold text-brand">
                  {saving === t.id ? '…' : 'PNG'}
                </button>
              </figcaption>
            </figure>
          )
        })}
      </div>
    </div>
  )
}
