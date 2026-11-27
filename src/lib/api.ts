// Base URL of the `api` Lambda (Function URL). Unset while running against mocks.
export const API_URL = import.meta.env.VITE_API_URL ?? ''

export interface Health {
  ok: boolean
  table?: string
  time: string
}

export async function getHealth(): Promise<Health> {
  const res = await fetch(`${API_URL}/health`)
  if (!res.ok) throw new Error(`health ${res.status}`)
  return res.json()
}
