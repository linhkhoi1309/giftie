// Generates the card template backgrounds (PLAN.md task K0.4): 6 occasions × 4 layouts, original SVG art.
// Output: src/assets/card-templates/<occasion>-<layout>.svg + templates.json (index used by CardRenderer).
// The centre "safe area" stays clear so CardRenderer can lay the message over it (DESIGN.md §4.4).
// Run: node scripts/gen-card-templates.mjs
import { mkdirSync, writeFileSync } from 'node:fs'

const W = 800
const H = 1000
const SAFE = { x: 110, y: 260, width: 580, height: 480 } // text area, kept free of motifs
const OUT = 'src/assets/card-templates'

// ---------- deterministic randomness ----------
function rng(seed) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

// ---------- motifs (each returns SVG markup centred on x, y) ----------
const g = (x, y, s, r, body, o = 1) =>
  `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(1)}) scale(${s.toFixed(2)})" opacity="${o}">${body}</g>`

const motifs = {
  balloon: (c) =>
    `<path d="M0 46 C-4 70 8 88 -2 120" stroke="${c.dark}" stroke-width="1.6" fill="none"/>` +
    `<ellipse cx="0" cy="0" rx="34" ry="44" fill="${c.main}"/>` +
    `<path d="M-6 44 L6 44 L0 52 Z" fill="${c.main}"/>` +
    `<ellipse cx="-12" cy="-16" rx="7" ry="12" fill="#fff" opacity=".35"/>`,
  confetti: (c) => `<rect x="-6" y="-2.5" width="12" height="5" rx="1.5" fill="${c.main}"/>`,
  dot: (c) => `<circle r="5" fill="${c.main}"/>`,
  sparkle: (c) => `<path d="M0 -16 L4 -4 L16 0 L4 4 L0 16 L-4 4 L-16 0 L-4 -4 Z" fill="${c.main}"/>`,
  cake: (c) =>
    `<rect x="-40" y="-10" width="80" height="44" rx="8" fill="${c.main}"/>` +
    `<rect x="-40" y="-10" width="80" height="12" rx="6" fill="#fff" opacity=".7"/>` +
    `<rect x="-3" y="-34" width="6" height="24" rx="2" fill="${c.dark}"/>` +
    `<path d="M0 -48 C6 -40 4 -36 0 -34 C-4 -36 -6 -40 0 -48 Z" fill="#ffb300"/>`,
  flower: (c) => {
    let p = ''
    for (let i = 0; i < 5; i++) p += `<ellipse cx="0" cy="-17" rx="11" ry="17" fill="${c.main}" transform="rotate(${i * 72})"/>`
    return p + `<circle r="8" fill="${c.dark}"/>`
  },
  rose: (c) =>
    `<circle r="26" fill="${c.main}"/>` +
    `<path d="M-14 -4 C-12 -18 12 -18 14 -4 C10 8 -10 8 -14 -4 Z" fill="${c.dark}" opacity=".55"/>` +
    `<path d="M-6 -6 C-4 -12 6 -12 6 -4" stroke="${c.dark}" stroke-width="2" fill="none"/>`,
  leaf: (c) =>
    `<path d="M0 -30 C18 -14 18 14 0 30 C-18 14 -18 -14 0 -30 Z" fill="${c.leaf}"/>` +
    `<path d="M0 -26 L0 26" stroke="#fff" stroke-width="1.4" opacity=".5"/>`,
  heart: (c) => `<path d="M0 12 C-26 -6 -18 -30 0 -18 C18 -30 26 -6 0 12 Z" fill="${c.main}"/>`,
  book: (c) =>
    `<rect x="-34" y="-24" width="68" height="48" rx="4" fill="${c.main}"/>` +
    `<rect x="-30" y="-20" width="28" height="40" fill="#fff" opacity=".85"/>` +
    `<rect x="2" y="-20" width="28" height="40" fill="#fff" opacity=".85"/>` +
    `<path d="M-26 -10 H-8 M-26 -2 H-8 M-26 6 H-12 M6 -10 H24 M6 -2 H24 M6 6 H20" stroke="${c.dark}" stroke-width="2" opacity=".4"/>`,
  pencil: (c) =>
    `<rect x="-6" y="-40" width="12" height="64" fill="${c.main}"/>` +
    `<path d="M-6 24 L6 24 L0 40 Z" fill="#f5d6a8"/><path d="M-2 34 L2 34 L0 40 Z" fill="${c.dark}"/>`,
  star: (c) =>
    `<path d="M0 -22 L6 -7 L22 -7 L9 3 L14 19 L0 9 L-14 19 L-9 3 L-22 -7 L-6 -7 Z" fill="${c.main}"/>`,
  blossom: (c) => {
    // hoa mai / hoa đào: 5 round petals + stamens
    let p = ''
    for (let i = 0; i < 5; i++) p += `<circle cx="0" cy="-14" r="12" fill="${c.main}" transform="rotate(${i * 72})"/>`
    for (let i = 0; i < 6; i++) p += `<path d="M0 0 L0 -10" stroke="${c.dark}" stroke-width="1.4" transform="rotate(${i * 60})"/>`
    return p + `<circle r="5" fill="${c.dark}"/>`
  },
  lantern: (c) =>
    `<path d="M0 -70 L0 -44" stroke="${c.dark}" stroke-width="2"/>` +
    `<rect x="-14" y="-46" width="28" height="8" rx="2" fill="#ffc107"/>` +
    `<ellipse cx="0" cy="-6" rx="34" ry="34" fill="${c.main}"/>` +
    `<path d="M-14 -36 C-22 -14 -22 4 -14 26 M14 -36 C22 -14 22 4 14 26 M0 -40 L0 28" stroke="#ffc107" stroke-width="1.6" fill="none" opacity=".7"/>` +
    `<rect x="-14" y="26" width="28" height="8" rx="2" fill="#ffc107"/>` +
    `<path d="M-6 34 L-6 60 M0 34 L0 64 M6 34 L6 60" stroke="#ffc107" stroke-width="2"/>`,
  rings: (c) =>
    `<circle cx="-14" cy="0" r="24" stroke="${c.main}" stroke-width="6" fill="none"/>` +
    `<circle cx="14" cy="0" r="24" stroke="${c.main}" stroke-width="6" fill="none" opacity=".85"/>` +
    `<path d="M-14 -30 L-8 -24 L-14 -18 L-20 -24 Z" fill="#fff" stroke="${c.main}" stroke-width="2"/>`,
}

// Branch with blossoms (Tết) drawn along a curve from a corner
function branch(x, y, dir, c, rand) {
  const len = 260
  const ex = x + dir.x * len
  const ey = y + dir.y * len * 0.6
  let s = `<path d="M${x} ${y} Q${(x + ex) / 2 + dir.y * 40} ${(y + ey) / 2 - 40} ${ex} ${ey}" stroke="${c.branch}" stroke-width="7" fill="none" stroke-linecap="round"/>`
  for (let i = 1; i <= 6; i++) {
    const t = i / 6.5
    const bx = x + (ex - x) * t + (rand() - 0.5) * 30
    const by = y + (ey - y) * t - 30 * Math.sin(Math.PI * t) + (rand() - 0.5) * 30
    s += g(bx, by, 0.7 + rand() * 0.5, rand() * 72, motifs.blossom(c))
  }
  return s
}

// ---------- occasions ----------
const occasions = {
  birthday: {
    label: { vi: 'Sinh nhật', en: 'Birthday' },
    bg: ['#fff4e6', '#ffe3ec'], deep: '#5b2a86',
    colors: ['#ff6b6b', '#ffc93c', '#4ecdc4', '#a50064', '#7b61ff'], dark: '#3d3d4a', leaf: '#81c784',
    big: ['balloon', 'balloon', 'cake'], small: ['confetti', 'dot', 'sparkle'],
  },
  women: {
    label: { vi: '20/10 · 8/3', en: "Women's Day" },
    bg: ['#fff0f5', '#fce4ec'], deep: '#880e4f',
    colors: ['#e91e63', '#f48fb1', '#ad1457', '#ffb74d'], dark: '#6a1b3a', leaf: '#81c784',
    big: ['rose', 'flower', 'leaf'], small: ['heart', 'dot', 'leaf'],
  },
  teacher: {
    label: { vi: '20/11', en: "Teachers' Day" },
    bg: ['#f1f8e9', '#e3f2fd'], deep: '#0d3b66',
    colors: ['#1565c0', '#43a047', '#ffb300', '#e53935'], dark: '#263238', leaf: '#66bb6a',
    big: ['book', 'flower', 'pencil'], small: ['star', 'dot', 'leaf'],
  },
  tet: {
    label: { vi: 'Tết', en: 'Lunar New Year' },
    bg: ['#fff8e1', '#ffecb3'], deep: '#8e0000',
    colors: ['#ffc107', '#f06292', '#d32f2f'], dark: '#8d4a00', leaf: '#7cb342', branch: '#6d4c41',
    big: ['lantern', 'blossom'], small: ['blossom', 'dot', 'sparkle'],
  },
  wedding: {
    label: { vi: 'Đám cưới', en: 'Wedding' },
    bg: ['#ffffff', '#fdf6f0'], deep: '#4a3b2a',
    colors: ['#c9a227', '#e57373', '#f8bbd0'], dark: '#7a5c1e', leaf: '#a5d6a7',
    big: ['rings', 'heart', 'rose'], small: ['heart', 'sparkle', 'dot'],
  },
  thanks: {
    label: { vi: 'Cảm ơn', en: 'Thank you' },
    bg: ['#f3f8f2', '#fff9f0'], deep: '#1b5e20',
    colors: ['#2e7d32', '#81c784', '#ffb74d', '#a50064'], dark: '#33402f', leaf: '#66bb6a',
    big: ['leaf', 'flower', 'heart'], small: ['leaf', 'dot', 'heart'],
  },
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const inSafe = (x, y, pad = 40) =>
  x > SAFE.x - pad && x < SAFE.x + SAFE.width + pad && y > SAFE.y - pad && y < SAFE.y + SAFE.height + pad

function palette(o, rand, onDeep = false) {
  const main = o.colors[Math.floor(rand() * o.colors.length)]
  return { main: onDeep && main === o.deep ? '#fff' : main, dark: o.dark, leaf: o.leaf, branch: o.branch ?? o.dark }
}

function pick(list, rand) {
  return list[Math.floor(rand() * list.length)]
}

// ---------- layouts ----------
const layouts = {
  // Soft gradient, motif clusters in the top-left and bottom-right corners
  corners(o, rand) {
    let s = ''
    for (const [cx, cy] of [[150, 150], [W - 150, H - 150]]) {
      for (let i = 0; i < 9; i++) {
        const x = clamp(cx + (rand() - 0.5) * 240, 60, W - 60)
        const y = clamp(cy + (rand() - 0.5) * 200, 70, H - 70)
        if (!inSafe(x, y, 10)) s += g(x, y, 0.85 + rand() * 0.6, (rand() - 0.5) * 50, motifs[pick(o.big, rand)](palette(o, rand)))
      }
      for (let i = 0; i < 24; i++) {
        const x = clamp(cx + (rand() - 0.5) * 360, 20, W - 20)
        const y = clamp(cy + (rand() - 0.5) * 300, 20, H - 20)
        if (!inSafe(x, y)) s += g(x, y, 0.8 + rand(), rand() * 360, motifs[pick(o.small, rand)](palette(o, rand)), 0.85)
      }
    }
    if (o.branch) s += branch(0, 40, { x: 1, y: 1 }, palette(o, rand), rand) + branch(W, H - 30, { x: -1, y: -1 }, palette(o, rand), rand)
    return { bg: gradient(o.bg), body: s, text: '#1f1f24' }
  },
  // A row of large motifs across the top, a soft wave at the bottom
  band(o, rand) {
    let s = ''
    for (let i = 0; i < 7; i++) {
      const x = 60 + i * 113 + (rand() - 0.5) * 30
      const y = 120 + (rand() - 0.5) * 60
      s += g(x, y, 0.9 + rand() * 0.4, (rand() - 0.5) * 30, motifs[pick(o.big, rand)](palette(o, rand)))
    }
    for (let i = 0; i < 18; i++) s += g(rand() * W, 200 + rand() * 40, 0.7 + rand() * 0.6, rand() * 360, motifs[pick(o.small, rand)](palette(o, rand)), 0.8)
    const c1 = o.colors[0]
    const c2 = o.colors[1 % o.colors.length]
    s += `<path d="M0 ${H - 130} C200 ${H - 190} 400 ${H - 70} ${W} ${H - 150} L${W} ${H} L0 ${H} Z" fill="${c1}" opacity=".25"/>`
    s += `<path d="M0 ${H - 80} C260 ${H - 140} 520 ${H - 30} ${W} ${H - 100} L${W} ${H} L0 ${H} Z" fill="${c2}" opacity=".3"/>`
    return { bg: gradient(o.bg), body: s, text: '#1f1f24' }
  },
  // Light all-over pattern, faded behind a soft white panel for the text
  pattern(o, rand) {
    let s = ''
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 7; col++) {
        const x = col * 125 + (row % 2) * 62 + (rand() - 0.5) * 20
        const y = row * 120 + 40 + (rand() - 0.5) * 20
        const big = rand() < 0.35
        const name = big ? pick(o.big, rand) : pick(o.small, rand)
        s += g(x, y, big ? 0.55 : 0.9, rand() * 360, motifs[name](palette(o, rand)), 0.45)
      }
    }
    s += `<rect x="${SAFE.x - 40}" y="${SAFE.y - 40}" width="${SAFE.width + 80}" height="${SAFE.height + 80}" rx="36" fill="#fff" opacity=".88"/>`
    return { bg: gradient(o.bg), body: s, text: '#1f1f24' }
  },
  // Deep, rich background with a thin border and light motifs: text is light
  bold(o, rand) {
    let s = `<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="28" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>`
    s += `<rect x="48" y="48" width="${W - 96}" height="${H - 96}" rx="22" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="1"/>`
    for (let i = 0; i < 70; i++) {
      const edge = Math.floor(rand() * 4)
      const t = rand()
      const x = edge < 2 ? 70 + t * (W - 140) : edge === 2 ? 90 + rand() * 60 : W - 90 - rand() * 60
      const y = edge === 0 ? 90 + rand() * 80 : edge === 1 ? H - 90 - rand() * 80 : 120 + t * (H - 240)
      if (inSafe(x, y)) continue
      const name = rand() < 0.4 ? pick(o.big, rand) : pick(o.small, rand)
      s += g(x, y, 0.7 + rand() * 0.5, (rand() - 0.5) * 60, motifs[name](palette(o, rand, true)), 0.95)
    }
    if (o.branch) s += branch(W, 60, { x: -1, y: 1 }, { ...palette(o, rand, true), branch: '#3e2723' }, rand)
    return { bg: `<rect width="${W}" height="${H}" fill="${o.deep}"/>`, body: s, text: '#ffffff' }
  },
}

function gradient([a, b]) {
  return `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#bg)"/>`
}

// ---------- write ----------
mkdirSync(OUT, { recursive: true })
const index = []
let seed = 2026
for (const [occasion, o] of Object.entries(occasions)) {
  for (const [layout, draw] of Object.entries(layouts)) {
    const rand = rng(seed++)
    const { bg, body, text } = draw(o, rand)
    const id = `${occasion}-${layout}`
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${bg}${body}</svg>\n`
    writeFileSync(`${OUT}/${id}.svg`, svg)
    index.push({ id, occasion, layout, label: o.label, file: `${id}.svg`, textColor: text, accentColor: layout === 'bold' ? '#ffffff' : o.colors[0], safeArea: SAFE })
  }
}
writeFileSync(`${OUT}/templates.json`, JSON.stringify({ width: W, height: H, templates: index }, null, 2) + '\n')
console.log(`wrote ${index.length} templates to ${OUT}`)
