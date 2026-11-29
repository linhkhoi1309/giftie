/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_USER_POOL_ID?: string
  readonly VITE_USER_POOL_CLIENT_ID?: string
  readonly VITE_API_URL?: string
  readonly VITE_AGENT_URL?: string
  readonly VITE_MOCK_API?: string
}
