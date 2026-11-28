import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda'
import type { GroupFund, OccasionType } from '../../src/shared/contracts'
import * as repo from '../shared/repo'
import { cardMeta, fallbackMeta, fundMeta, inject, type Meta } from './meta'

// The `share` Lambda (PLAN.md §4.8, B4.7): GET /c/:slug and /g/:slug, proxied here by Amplify Hosting (rewrite rules
// in infra/setup.sh). Public: it only reveals what the public card / fund pages show anyway (names, title,
// progress), never the card text. Fetches the app's index.html from WEB_URL (our own site, never a user's URL) and
// keeps it for 5 minutes.

const WEB_URL = (process.env.WEB_URL ?? '').replace(/\/$/, '')
let cached: { html: string; at: number } | undefined

async function appIndex(): Promise<string> {
  if (cached && Date.now() - cached.at < 300_000) return cached.html
  const res = await fetch(`${WEB_URL}/index.html`, { signal: AbortSignal.timeout(3000) })
  if (!res.ok) throw new Error(`index.html ${res.status}`)
  cached = { html: await res.text(), at: Date.now() }
  return cached.html
}

async function metaFor(kind: string, slug: string, path: string): Promise<Meta> {
  if (kind === 'c') {
    const hit = await repo.findBySlug<repo.StoredCard>(slug, 'CARD')
    if (!hit) return fallbackMeta(WEB_URL, path)
    const card = hit.item
    const [profile, order] = await Promise.all([
      repo.getStoredProfile(hit.owner),
      card.orderId ? repo.getOrder(hit.owner, card.orderId) : undefined,
    ])
    const rid = card.recipientId ?? order?.recipientId
    const recipient = rid ? await repo.getRecipient(hit.owner, rid) : undefined
    return cardMeta(WEB_URL, slug, {
      templateId: card.templateId,
      fromName: card.fromNames.join(', ') || profile.name,
      recipientName: recipient?.name ?? '',
      occasionType: card.occasionType as OccasionType | undefined,
      transferAmount: order?.type === 'transfer' ? order.transferAmount : undefined,
    })
  }
  const hit = await repo.findBySlug<GroupFund>(slug, 'FUND')
  return hit ? fundMeta(WEB_URL, slug, hit.item) : fallbackMeta(WEB_URL, path)
}

export async function handler(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const path = event.rawPath
  const m = /^\/(c|g)\/([A-Za-z0-9_-]{1,80})\/?$/.exec(path)
  let index: string
  try {
    index = await appIndex()
  } catch (err) {
    console.error(JSON.stringify({ msg: 'share: no index.html', error: (err as Error).message }))
    return { statusCode: 302, headers: { location: WEB_URL || '/' } }
  }
  let meta = fallbackMeta(WEB_URL, path)
  if (m) {
    try {
      meta = await metaFor(m[1], m[2], path)
    } catch (err) {
      console.error(JSON.stringify({ msg: 'share: lookup failed', path, error: (err as Error).message }))
    }
  }
  return {
    statusCode: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
    body: inject(index, meta),
  }
}
