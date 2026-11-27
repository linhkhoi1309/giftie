import { useEffect, useState } from 'react'

// The current time as state, refreshed every `everyMs`, so components can show "overdue" / countdowns
// without reading the clock during render.
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}
