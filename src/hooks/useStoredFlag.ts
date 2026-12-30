import { useState } from 'react'

// An on/off choice remembered on this phone. Off until switched on.
export function useStoredFlag(key: string): [boolean, () => void] {
  const [on, setOn] = useState(() => localStorage.getItem(key) === '1')
  const toggle = () => {
    localStorage.setItem(key, on ? '0' : '1')
    setOn(!on)
  }
  return [on, toggle]
}
