// Link-preview images (PLAN.md §4.8, B4.7): one 1200×630 PNG per card template, public/og/<templateId>.png, used
// as og:image by the share Lambda. Zalo and Messenger don't show SVG previews, hence PNGs. Each image is the
// portrait template on a soft wash of its accent colour, with no text (no font dependency).
//
// Needs a rasterizer that isn't a project dependency, so install it just for this run:
//   npm i --no-save @resvg/resvg-js && node scripts/gen-og-images.mjs
// (works in CloudShell too). Commit the PNGs in public/og/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

let Resvg
try {
  ;({ Resvg } = await import('@resvg/resvg-js'))
} catch {
  console.error('Install the rasterizer first: npm i --no-save @resvg/resvg-js')
  process.exit(1)
}

const dir = 'src/assets/card-templates'
const { templates } = JSON.parse(readFileSync(`${dir}/templates.json`, 'utf8'))
mkdirSync('public/og', { recursive: true })

const W = 1200
const H = 630
const cardH = 560
const cardW = (cardH * 800) / 1000

for (const t of templates) {
  const svg = readFileSync(`${dir}/${t.file}`, 'utf8')
  const data = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  const x = (W - cardW) / 2
  const y = (H - cardH) / 2
  const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${t.accentColor}" stop-opacity="0.18"/>
      <stop offset="1" stop-color="${t.accentColor}" stop-opacity="0.42"/>
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000" flood-opacity="0.18"/>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="#fff"/>
  <rect width="${W}" height="${H}" fill="url(#wash)"/>
  <g filter="url(#shadow)" transform="rotate(-3 ${W / 2} ${H / 2})">
    <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="18" fill="#fff"/>
    <image href="${data}" x="${x}" y="${y}" width="${cardW}" height="${cardH}" preserveAspectRatio="xMidYMid slice"/>
  </g>
</svg>`
  const png = new Resvg(frame, { fitTo: { mode: 'width', value: W } }).render().asPng()
  writeFileSync(`public/og/${t.id}.png`, png)
  console.log(`public/og/${t.id}.png  ${Math.round(png.length / 1024)} KB`)
}
