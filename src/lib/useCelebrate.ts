import { useEffect, useRef, useState } from 'react'

// True for ~3 s when `reached` flips from false to true while the screen is open (not when it opens already full),
// so confetti marks the moment a fund hits 100%.
export function useCelebrate(reached: boolean | undefined): boolean {
  const previous = useRef(reached)
  const [show, setShow] = useState(false)
  useEffect(() => {
    const was = previous.current
    previous.current = reached
    if (was === false && reached) {
      setShow(true)
      const timer = setTimeout(() => setShow(false), 3200)
      return () => clearTimeout(timer)
    }
  }, [reached])
  return show
}
