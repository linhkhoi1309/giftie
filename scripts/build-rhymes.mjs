// Builds the lục bát writer's data (B2.2) from the
// phamson02/vietnamese-poetry-corpus CSV (CC-BY-4.0, scraped from thivien.net):
//   https://huggingface.co/datasets/phamson02/vietnamese-poetry-corpus  →  poems_dataset.csv (~160 MB)
//
//   node --experimental-strip-types scripts/build-rhymes.mjs path/to/poems_dataset.csv
//
// Run once offline; the outputs are committed:
// - backend/shared/rhymes.json: per rhyme (rhymeOf), the thanh bằng syllables that real poets placed in rhyme
//   positions (syllable 6 of a 6-line, 6 and 8 of an 8-line) of couplets that pass our own checker, most used
//   first. Common rhyme words first is what keeps repairs from reaching for rare words.
// - backend/shared/bigrams.bin: counts of adjacent syllable pairs within lines, over every poem (all genres),
//   keyed by toneKey so old/new tone placement match; pairs seen fewer than MIN_PAIR times are dropped.

import { readFileSync, writeFileSync } from 'node:fs'
import { MAX_IDS, encodeBigrams, toneKey } from '../backend/shared/ngram.ts'
import { checkVerse, isBang, rhymeOf, syllables } from '../backend/shared/poem.ts'

const PER_RHYME = 30
const MIN_COUNT = 8
const MIN_PAIR = 2

const file = process.argv[2]
if (!file) {
  console.error('usage: node --experimental-strip-types scripts/build-rhymes.mjs poems_dataset.csv')
  process.exit(1)
}

// Minimal RFC 4180 reader: quoted fields may hold commas, newlines and doubled quotes
function* rows(text) {
  let field = ''
  let row = []
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      yield row
      row = []
      field = ''
    } else if (c !== '\r') field += c
  }
  if (field || row.length) yield [...row, field]
}

const text = readFileSync(file, 'utf8')
const it = rows(text)
const header = it.next().value
const col = (name) => header.indexOf(name)
const [cContent, cGenre] = [col('content'), col('genre')]

const atRhyme = new Map() // syllable → times seen in a rhyme position of a valid couplet
const sylCount = new Map() // toneKey → count
const pairs = new Map() // "keyA keyB" → count
let poems = 0
let couplets = 0
const WORD = /^\p{L}+$/u

for (const r of it) {
  // Lines are stored as "line , <\n> line"
  const lines = r[cContent]
    .split(/\n/)
    .map((l) => l.replace(/^\s*>\s*/, '').replace(/\s*<\s*$/, '').trim())
    .filter(Boolean)
  for (const line of lines) {
    const keys = syllables(line)
      .filter((w) => WORD.test(w))
      .map(toneKey)
    for (const k of keys) sylCount.set(k, (sylCount.get(k) ?? 0) + 1)
    for (let i = 0; i + 1 < keys.length; i++) {
      const k = `${keys[i]} ${keys[i + 1]}`
      pairs.set(k, (pairs.get(k) ?? 0) + 1)
    }
  }
  if (r[cGenre] !== 'lục bát') continue
  poems++
  for (let i = 0; i + 1 < lines.length; i++) {
    const six = syllables(lines[i])
    const eight = syllables(lines[i + 1])
    if (six.length !== 6 || eight.length !== 8) continue
    if (!checkVerse(`${lines[i]}\n${lines[i + 1]}`, 'luc_bat').ok) continue
    couplets++
    for (const w of [six[5], eight[5], eight[7]]) {
      const s = w.normalize('NFC').toLowerCase()
      if (WORD.test(s) && isBang(s)) atRhyme.set(s, (atRhyme.get(s) ?? 0) + 1)
    }
    i++ // next couplet starts after this 8-line
  }
}

const groups = new Map()
for (const [w, n] of atRhyme) {
  if (n < MIN_COUNT) continue
  const rh = rhymeOf(w)
  if (!rh) continue
  const g = groups.get(rh) ?? []
  g.push([w, n])
  groups.set(rh, g)
}

const out = {}
for (const [rh, g] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
  if (g.length < 2) continue
  out[rh] = g
    .sort((a, b) => b[1] - a[1])
    .slice(0, PER_RHYME)
    .map(([w]) => w)
}

// Bigram table: ids for syllables in kept pairs, most frequent first (ids must stay under MAX_IDS)
const keptPairs = [...pairs].filter(([, n]) => n >= MIN_PAIR)
const used = new Set(keptPairs.flatMap(([k]) => k.split(' ')))
const ids = [...used].sort((a, b) => (sylCount.get(b) ?? 0) - (sylCount.get(a) ?? 0))
if (ids.length >= MAX_IDS) throw new Error(`${ids.length} syllables, more than ${MAX_IDS}`)
const idOf = new Map(ids.map((s, i) => [s, i]))
const bin = encodeBigrams(
  ids,
  keptPairs.map(([k, n]) => {
    const [a, b] = k.split(' ')
    return [idOf.get(a) * MAX_IDS + idOf.get(b), n]
  }),
)
writeFileSync(new URL('../backend/shared/bigrams.bin', import.meta.url), bin)
console.log(
  `bigrams: ${keptPairs.length} pairs (seen >= ${MIN_PAIR}×) over ${ids.length} syllables, ${(bin.length / 1024 / 1024).toFixed(1)} MB`,
)

const json = JSON.stringify(out)
writeFileSync(new URL('../backend/shared/rhymes.json', import.meta.url), `${json}\n`)
console.log(
  `${poems} lục bát poems, ${couplets} valid couplets, ${Object.keys(out).length} rhymes, ${Object.values(out).flat().length} words, ${(json.length / 1024).toFixed(1)} KB`,
)
