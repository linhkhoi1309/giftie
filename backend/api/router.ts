import type { ApiResponse, ApiRoute } from '../../src/shared/contracts'
import type { AuthUser } from '../shared/auth'

// Route table keyed by the same "METHOD /path/:param" strings as ApiRoutes, so a handler's return type is checked
// against the contract. Public routes (no token) are the ones under /health, /public/ and /momo/.

export interface Ctx<P extends boolean = false> {
  params: Record<string, string>
  query: Record<string, string>
  body: unknown
  user: P extends true ? undefined : AuthUser
}

type Handler<R extends ApiRoute> = (ctx: Ctx<IsPublic<R>>) => Promise<ApiResponse<R>>
type IsPublic<R extends string> = R extends `${string} /public/${string}` | `${string} /momo/${string}` | 'GET /health'
  ? true
  : false

export type Routes = { [R in ApiRoute]?: Handler<R> }

export const isPublicPath = (path: string) =>
  path === '/health' || path.startsWith('/public/') || path.startsWith('/momo/')

// Finds the route for a request; params are URL-decoded. Static segments win over :params at the same position,
// so "/orders/abc" and a future "/orders/export" can't collide.
export function match(
  routes: readonly string[],
  method: string,
  path: string,
): { route: string; params: Record<string, string> } | undefined {
  const parts = path.replace(/\/+$/, '').split('/').slice(1)
  let best: { route: string; params: Record<string, string>; score: number } | undefined
  for (const route of routes) {
    const [m, template] = route.split(' ')
    if (m !== method) continue
    const segs = template.split('/').slice(1)
    if (segs.length !== parts.length) continue
    const params: Record<string, string> = {}
    let score = 0
    const ok = segs.every((seg, i) => {
      if (seg.startsWith(':')) {
        if (!parts[i]) return false
        try {
          params[seg.slice(1)] = decodeURIComponent(parts[i])
        } catch {
          return false
        }
        return true
      }
      score++
      return seg === parts[i]
    })
    if (ok && (!best || score > best.score)) best = { route, params, score }
  }
  return best && { route: best.route, params: best.params }
}
