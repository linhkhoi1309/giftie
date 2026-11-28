import { readFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'

// Syllable-pair (bigram) counts from the Vietnamese poetry corpus (B2.2), used as a cheap, objective naturalness
// check. Live test 28/11: every word-salad line Nova wrote had a pair never seen in ~200k poems ("hồ bồ",
// "khoẻ cơm", "tây quà"), while normal lines didn't, and Nova itself rated those lines 4–5 out of 5.
//
// bigrams.bin is built offline by scripts/build-rhymes.mjs and shipped next to the bundle (backend/build.mjs
// copies it). Format, gzipped: u32 byte length + syllable keys joined by "\n" (UTF-8), u32 n, then n u32 pair
// keys (idA * 32768 + idB, sorted) and n u16 counts (capped).

// Tone marks: grave, acute, tilde, hook, dot. Keys ignore where the mark sits, so "khoẻ" (old style) = "khỏe".
const TONE_MARKS = ['̀', '́', '̃', '̉', '̣']

export function toneKey(syllable: string): string {
  const d = syllable.normalize('NFD').toLowerCase()
  let tone = 0
  let base = ''
  for (const ch of d) {
    const t = TONE_MARKS.indexOf(ch)
    if (t >= 0) tone = t + 1
    else base += ch
  }
  return `${base.normalize('NFC')}${tone}`
}

export const MAX_IDS = 32768

export function encodeBigrams(syllables: string[], pairs: [number, number][]): Buffer {
  const sylBuf = Buffer.from(syllables.join('\n'), 'utf8')
  const sorted = [...pairs].sort((a, b) => a[0] - b[0])
  const head = Buffer.alloc(4)
  head.writeUInt32LE(sylBuf.length)
  const n = Buffer.alloc(4)
  n.writeUInt32LE(sorted.length)
  const keys = Buffer.alloc(sorted.length * 4)
  const counts = Buffer.alloc(sorted.length * 2)
  sorted.forEach(([k, c], i) => {
    keys.writeUInt32LE(k, i * 4)
    counts.writeUInt16LE(Math.min(c, 65535), i * 2)
  })
  return gzipSync(Buffer.concat([head, sylBuf, n, keys, counts]), { level: 9 })
}

interface Table {
  ids: Map<string, number>
  keys: Uint32Array
  counts: Uint16Array
}

let table: Table | undefined | null

export function decodeBigrams(gz: Buffer): Table {
  const buf = gunzipSync(gz)
  let o = 0
  const sylLen = buf.readUInt32LE(o)
  o += 4
  const syllables = buf.subarray(o, o + sylLen).toString('utf8').split('\n')
  o += sylLen
  const n = buf.readUInt32LE(o)
  o += 4
  // Copy into fresh buffers: typed arrays need aligned offsets
  const keys = new Uint32Array(n)
  for (let i = 0; i < n; i++) keys[i] = buf.readUInt32LE(o + i * 4)
  o += n * 4
  const counts = new Uint16Array(n)
  for (let i = 0; i < n; i++) counts[i] = buf.readUInt16LE(o + i * 2)
  return { ids: new Map(syllables.map((s, i) => [s, i])), keys, counts }
}

function load(): Table | undefined {
  if (table === undefined) {
    try {
      table = decodeBigrams(readFileSync(new URL('./bigrams.bin', import.meta.url)))
    } catch (err) {
      console.warn(JSON.stringify({ msg: 'bigrams.bin not loaded; naturalness check off', error: String(err) }))
      table = null
    }
  }
  return table ?? undefined
}

export const bigramsLoaded = () => !!load()

// How often "a b" appears in the corpus; undefined when the table isn't available
export function pairCount(a: string, b: string): number | undefined {
  const t = load()
  if (!t) return undefined
  const ia = t.ids.get(toneKey(a))
  const ib = t.ids.get(toneKey(b))
  if (ia === undefined || ib === undefined) return 0
  const k = ia * MAX_IDS + ib
  let lo = 0
  let hi = t.keys.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const v = t.keys[mid]
    if (v === k) return t.counts[mid]
    if (v < k) lo = mid + 1
    else hi = mid - 1
  }
  return 0
}

// Adjacent pairs in a line that never occur in the corpus. `keep` = syllables to ignore (names from the card
// context, e.g. "Tây Hồ", "Vy"), since a name can sit next to anything.
export function unseenPairs(syl: string[], keep: Set<string> = new Set()): string[] {
  if (!load()) return []
  const out: string[] = []
  for (let i = 0; i + 1 < syl.length; i++) {
    const [a, b] = [syl[i], syl[i + 1]]
    if (keep.has(toneKey(a)) || keep.has(toneKey(b))) continue
    if (pairCount(a, b) === 0) out.push(`${a} ${b}`.toLocaleLowerCase('vi'))
  }
  return out
}

// Mean log pair count of a line: higher reads more like real Vietnamese (for ranking, not gating)
export function fluency(syl: string[]): number {
  if (!load() || syl.length < 2) return 0
  let sum = 0
  for (let i = 0; i + 1 < syl.length; i++) sum += Math.log1p(pairCount(syl[i], syl[i + 1]) ?? 0)
  return sum / (syl.length - 1)
}
