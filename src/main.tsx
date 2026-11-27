import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import './fonts'
import './index.css'
import './i18n'
import App from './App.tsx'
import { ApiFailure } from './lib/api'
import './lib/auth' // configures Amplify Auth and restores the session

// Don't retry client errors (404, 401…): they won't fix themselves, and retrying hides them for seconds.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, err) => !(err instanceof ApiFailure && err.status < 500) && count < 2 },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
