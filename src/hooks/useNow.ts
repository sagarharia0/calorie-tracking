import { useEffect, useState } from 'react'

// The current time, refreshed every frame while mounted.
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now())
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return now
}
