// AI card background library (PLAN.md B4.9). Run once, from CloudShell as our IAM user (the Lambda role can't call
// image models; Stability on Bedrock is only offered in us-east-1). About 48 images, roughly $3 in total.
//
//   npm i --no-save @resvg/resvg-js            # rasterizes the template sketches
//   (cd backend && npm install)                # the Bedrock SDK
//   node scripts/gen-backgrounds.mjs --dry-run # prints what it would generate, costs nothing
//   node scripts/gen-backgrounds.mjs           # everything; or --only birthday,tet
//
// Each image: one card template set's "pattern" layout as the sketch (keeps the empty panel where the text goes),
// restyled by Stability Control Sketch for one interest theme (src/lib/backgrounds.ts THEMES). Output:
// src/assets/ai-backgrounds/<set>-<theme>.jpg + index.json for pickBackground. Existing files are skipped, so a
// failed run can simply be repeated.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : undefined

const SETS = { birthday: 'Sinh nhật', women: 'Ngày Phụ nữ', teacher: 'Ngày Nhà giáo', tet: 'Tết', wedding: 'Mừng cưới', thanks: 'Cảm ơn' }
const OCCASION_STYLE = {
  birthday: 'birthday celebration, confetti',
  women: 'Vietnamese Women’s Day, roses and spring colors',
  teacher: 'Vietnamese Teachers’ Day, chalk and flowers',
  tet: 'Vietnamese Lunar New Year, apricot blossoms, red and gold',
  wedding: 'wedding, double happiness motif, ivory and blush',
  thanks: 'thank you card, warm and calm',
}
// Same list as src/lib/backgrounds.ts (kept here so this script runs with plain node)
const THEMES = [
  ['tea', 'tea cups, tea leaves and steam, soft watercolor', ['tra', 'ca phe', 'coffee', 'tea', 'matcha', 'phin']],
  ['flowers', 'blooming orchids and lotus flowers, delicate watercolor', ['hoa', 'lan', 'cay', 'flower', 'plant', 'orchid', 'trong']],
  ['music', 'musical notes and a vintage guitar, gentle pastel illustration', ['nhac', 'cai luong', 'music', 'trinh', 'hat']],
  ['sport', 'running shoes, badminton shuttlecocks and a football, cheerful flat illustration', ['chay', 'bong da', 'cau long', 'golf', 'the thao', 'run', 'yoga']],
  ['books', 'stacked books, reading glasses and a cup, cozy illustration', ['sach', 'doc', 'book', 'hoc']],
  ['travel', 'paper planes, a film camera and postcards, airy illustration', ['du lich', 'travel', 'chup anh', 'film', 'phim']],
  ['kids', 'teddy bears, toy robots and balloons, playful crayon illustration', ['lego', 'robot', 'khung long', 'gau bong', 'cong chua', 've tranh', 'toy']],
  ['beauty', 'silk ribbons, scented candles and petals, elegant soft illustration', ['skincare', 'ao dai', 'nen thom', 'my pham', 'beauty', 'nen']],
]

const OUT = 'src/assets/ai-backgrounds'
const indexFile = `${OUT}/index.json`
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : []

const jobs = Object.keys(SETS)
  .filter((s) => !only || only.includes(s))
  .flatMap((set) => THEMES.map(([theme, prompt, tags]) => ({ set, theme, prompt, tags, id: `${set}-${theme}` })))

if (dryRun) {
  for (const j of jobs)
    console.log(`${j.id}.jpg ← ${j.set}-pattern.svg · "${OCCASION_STYLE[j.set]}; ${j.prompt}"${existsSync(`${OUT}/${j.id}.jpg`) ? ' (exists)' : ''}`)
  console.log(`${jobs.length} images`)
  process.exit(0)
}

mkdirSync(OUT, { recursive: true })
let Resvg
try {
  ;({ Resvg } = await import('@resvg/resvg-js'))
} catch {
  console.error('Install the rasterizer first: npm i --no-save @resvg/resvg-js')
  process.exit(1)
}
const require = createRequire(new URL('../backend/package.json', import.meta.url))
const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime')
const bedrock = new BedrockRuntimeClient({ region: 'us-east-1' })

const sketches = {}
for (const j of jobs) {
  if (existsSync(`${OUT}/${j.id}.jpg`)) continue
  sketches[j.set] ??= Buffer.from(
    new Resvg(readFileSync(`src/assets/card-templates/${j.set}-pattern.svg`, 'utf8'), { fitTo: { mode: 'width', value: 800 } })
      .render()
      .asPng(),
  ).toString('base64')
  const body = {
    prompt: `Greeting card background, ${OCCASION_STYLE[j.set]}; ${j.prompt}. Leave the central panel empty and light for handwritten text. No text, no letters, no words.`,
    negative_prompt: 'text, letters, words, watermark, logo, signature, people, faces',
    image: sketches[j.set],
    control_strength: 0.6,
    output_format: 'jpeg',
  }
  try {
    const out = await bedrock.send(
      new InvokeModelCommand({
        modelId: 'us.stability.stable-image-control-sketch-v1:0',
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify(body),
      }),
    )
    const res = JSON.parse(Buffer.from(out.body).toString('utf8'))
    if (!res.images?.[0]) throw new Error(`no image (${JSON.stringify(res.finish_reasons ?? res)})`)
    writeFileSync(`${OUT}/${j.id}.jpg`, Buffer.from(res.images[0], 'base64'))
    if (!index.some((x) => x.id === j.id)) index.push({ id: j.id, set: j.set, theme: j.theme, tags: j.tags })
    writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`)
    console.log(`✓ ${j.id}.jpg`)
  } catch (err) {
    console.error(`✗ ${j.id}: ${err.name ?? ''} ${err.message}`)
  }
}
console.log(`${index.length} backgrounds in ${indexFile}`)
