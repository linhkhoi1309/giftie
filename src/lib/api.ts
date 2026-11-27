import { fetchAuthSession } from 'aws-amplify/auth'
import type { ApiError, ApiRequest, ApiResponse, ApiRoute } from '../shared/contracts'

// Base URL of the `api` Lambda (Function URL). Unset while running against mocks.
export const API_URL = import.meta.env.VITE_API_URL ?? ''

export class ApiFailure extends Error {
  readonly status: number
  readonly body: ApiError

  constructor(status: number, body: ApiError) {
    super(body.message)
    this.status = status
    this.body = body
  }
}

const PUBLIC_PREFIXES = ['/health', '/public/', '/momo/']

// Typed call for any route in ApiRoutes, e.g. api('GET /recipients/:id', { params: { id } })
export async function api<R extends ApiRoute>(
  route: R,
  opts: { params?: Record<string, string>; query?: Record<string, string>; body?: ApiRequest<R> } = {},
): Promise<ApiResponse<R>> {
  // Until the backend routes exist, VITE_MOCK_API=true answers everything except /health from local mocks.
  if (import.meta.env.VITE_MOCK_API === 'true' && route !== 'GET /health') {
    try {
      return await (await import('../mocks/apiMock')).mockApi(route, opts.params, opts.body)
    } catch (err) {
      const status = (err as { status?: number }).status ?? 500
      throw new ApiFailure(status, { error: (err as Error).message, message: (err as Error).message })
    }
  }

  const [method, template] = route.split(' ') as [string, string]
  const path = template.replace(/:(\w+)/g, (_, key: string) => encodeURIComponent(opts.params?.[key] ?? ''))
  const query = opts.query ? `?${new URLSearchParams(opts.query)}` : ''

  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  if (!PUBLIC_PREFIXES.some((p) => path.startsWith(p))) {
    const token = (await fetchAuthSession()).tokens?.accessToken?.toString()
    if (token) headers.authorization = `Bearer ${token}`
  }

  const res = await fetch(`${API_URL}${path}${query}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : undefined
  if (!res.ok) throw new ApiFailure(res.status, data ?? { error: 'http_error', message: res.statusText })
  return data as ApiResponse<R>
}

export const getHealth = () => api('GET /health')
