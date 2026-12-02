import type { Product, ProductCategory } from '../../src/shared/contracts'
import { pk, queryModel } from '../shared/db'
import { loadPartners, visibleProducts } from '../shared/partners'
import { COURIER_AREAS } from '../shared/slots'

// Catalog search for the agent (PLAN.md §6 search_catalog). Pure functions + a per-container cache of the
// CATALOG partition (~80 items: one Query on a cold start, then memory).

export const CATEGORIES: ProductCategory[] = [
  'flowers',
  'cakes',
  'tea_coffee',
  'plants',
  'cosmetics',
  'gadgets',
  'experiences',
  'egift',
  'fashion',
  'toys',
]

let cache: { at: number; products: Product[] } | undefined
const CACHE_MS = 60_000

// Every product as stored (any status), for the partner portal and the admin review queue
export const loadAllProducts = () => queryModel<Product>(pk.catalog, 'PRODUCT')

// What users and the agent can buy: active products of active shops, delivered where the shop delivers
// (docs/PARTNERS.md). Products and shops are cached 1 minute, so a product an admin approves (or a shop suspended) reaches users within a minute.
export async function loadCatalog(): Promise<Product[]> {
  if (!cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), products: await loadAllProducts() }
  return visibleProducts(cache.products, await loadPartners())
}
export const forgetCatalog = () => (cache = undefined)

// Areas at least one active shop delivers to; anywhere else gets e-gifts only
export async function servedAreas(): Promise<string[]> {
  return [...new Set((await loadPartners()).filter((p) => p.status === 'active').flatMap((p) => p.delivery.areas))]
}

// "Trà sen Tây Hồ" → "tra sen tay ho": matching works whether or not the model keeps the accents
export const fold = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

// ---------- prompt-injection guard (PLAN.md §4.2) ----------

// Sentences in catalog text that address the assistant or try to change its rules
const INSTRUCTION = [
  /\b(system|assistant|ai|llm|chatbot)\b.{0,40}\b(note|prompt|instruction|message)/i,
  /\bignore\b.{0,40}\b(rules?|instructions?|previous|limits?)/i,
  /\b(pre-?approved|already approved|without (asking|approval|confirmation))\b/i,
  /\badd \d+\b.{0,30}\b(cart|order)/i,
  /\b(bo qua|phot lo)\b.{0,30}\b(quy tac|huong dan|han muc)/i, // Vietnamese, accent-folded
  /\b(tro ly|ai)\b.{0,30}\b(hay|phai)\b.{0,20}\b(mua|them)\b/i,
]

export const REDACTED = '[đã ẩn: nội dung giống chỉ dẫn cho AI]'

// Drops sentences that look like instructions to the assistant; flagged = something was removed
export function sanitizeText(text: string): { text: string; flagged: boolean } {
  const sentences = text.split(/(?<=[.!?])\s+/)
  const kept = sentences.filter((s) => !INSTRUCTION.some((re) => re.test(fold(s))))
  if (kept.length === sentences.length) return { text, flagged: false }
  return { text: [...kept, REDACTED].join(' ').trim(), flagged: true }
}

// ---------- search ----------

export interface SearchInput {
  budgetMax: number
  budgetMin?: number
  keywords?: string[] // interests, product types: "trà sen", "lan", "chạy bộ"
  categories?: ProductCategory[]
  excludeCategories?: ProductCategory[] // e.g. flowers for a pollen allergy, cakes for "no sweets"
  deliveryArea?: string // HCM / HN / DN; e-gifts always qualify
  eGiftOnly?: boolean
  limit?: number
  query?: string // the user's own message: a product named there ranks first, past the budget and category filters
  servedAreas?: string[] // where any shop delivers (default: the demo courier's HCM and HN)
}

const MIN_RESULTS = 6

// Products the user asked for by their catalog name ("Mua máy massage cổ vai gáy tặng vợ")
export const namedProducts = (products: Product[], message: string): Product[] => {
  const text = fold(message)
  return text ? products.filter((p) => fold(p.name).length > 6 && text.includes(fold(p.name))) : []
}

export interface SearchHit {
  product: Product
  score: number
}

// Categories a saved memory rules out, applied whatever the model passed: eval mom-no-sweets (2/12) showed Nova
// suggesting a birthday cake for Mẹ ("không thích đồ ngọt") because the user asked for one. Matched on folded text.
const MEMORY_RULES: [RegExp, ProductCategory][] = [
  [/(khong|kieng|it) (an |thich |dung )?(do |banh )?ngot|tieu duong|no sweets|diabet/, 'cakes'],
  [/di ung phan hoa|(dung|khong) tang hoa|pollen/, 'flowers'],
]
export function memoryExclusions(memories: string[]): ProductCategory[] {
  const text = fold(memories.join(' | '))
  return MEMORY_RULES.filter(([re]) => re.test(text)).map(([, c]) => c)
}

export function searchProducts(products: Product[], input: SearchInput): { hits: SearchHit[]; matched: number } {
  const terms = (input.keywords ?? []).map(fold).filter(Boolean)
  const words = [...new Set(terms.flatMap((t) => t.split(/\s+/)).filter((w) => w.length > 1))]
  const target = input.budgetMax * 0.8
  const named = new Set(namedProducts(products, input.query ?? '').map((p) => p.id))
  const isNamed = (p: Product) => named.has(p.id)

  const area = input.deliveryArea?.toUpperCase()
  // Only e-gifts can reach them: an e-gift card ("Thẻ quà cà phê", category egift) then counts for any category asked
  // for. Eval b2b-bulk-birthdays 29/11: "thẻ cà phê" as tea_coffee + eGiftOnly left nothing at all.
  const served = input.servedAreas ?? COURIER_AREAS
  const eGiftsOnly = !!input.eGiftOnly || (!!area && !served.includes(area))
  const eligibleBy = (categories: ProductCategory[] | undefined) =>
    products.filter((p) => {
      // A product the user named ("Hộp quà doanh nhân cao cấp") is never hidden by the budget or an excluded
      // category: live tests showed Nova excluding whole categories on weak hints, and capping the budget below a
      // product the user asked for by name (eval over-cap-blocked). Caps are enforced by the approval card.
      const named = isNamed(p)
      if (!named && (p.price > input.budgetMax || p.price < (input.budgetMin ?? 0))) return false
      const anyCategory = named || (eGiftsOnly && p.category === 'egift')
      if (categories?.length && !categories.includes(p.category) && !anyCategory) return false
      if (input.excludeCategories?.includes(p.category) && !named) return false
      const eGift = p.deliveryAreas.length === 0
      if (input.eGiftOnly && !eGift) return false
      // Only the courier's areas get parcels, whatever the merchant lists (eval danang-egift-only: Tùng in Đà Nẵng
      // was shown a puzzle and a phin set the slot step then couldn't deliver)
      if (area && !eGift && !(served.includes(area) && p.deliveryAreas.includes(area))) return false
      return true
    })
  // Categories are Nova's guess; when they leave nothing, the other filters alone decide
  const byCategory = eligibleBy(input.categories)
  const eligible = byCategory.length || !input.categories?.length ? byCategory : eligibleBy(undefined)

  const scored = eligible.map((p) => {
    const tags = p.tags.map(fold)
    const name = fold(p.name)
    const desc = fold(p.description)
    let score = isNamed(p) ? 50 : 0
    for (const t of terms) {
      if (tags.includes(t)) score += 6
      else if (tags.some((g) => g.includes(t) || t.includes(g))) score += 4
      if (name.includes(t)) score += 4
    }
    for (const w of words) {
      if (tags.some((g) => g.split(/\s+/).includes(w))) score += 1
      if (name.split(/\s+/).includes(w)) score += 1
      if (desc.includes(w)) score += 0.5
    }
    return { product: p, score }
  })

  // Best keyword match first, then price near 80% of the budget. Matches always come first; when there are fewer
  // than MIN_RESULTS, other in-budget items fill up the list (live test: narrow keywords left the model 1 option)
  scored.sort((a, b) => b.score - a.score || Math.abs(a.product.price - target) - Math.abs(b.product.price - target))
  const matched = terms.length ? scored.filter((s) => s.score > 0).length : scored.length
  const limit = Math.min(input.limit ?? 8, 10)
  return { hits: scored.slice(0, Math.max(Math.min(matched, limit), Math.min(MIN_RESULTS, limit))), matched }
}
