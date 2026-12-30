import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToPantry } from '../lib/repo/pantry'
import type { PantryItem } from '../types/firestore'

// Live list of what's left at home. Null until the first load.
export function usePantry(): { items: PantryItem[] | null; error: boolean } {
  const { user } = useAuth()
  const [items, setItems] = useState<PantryItem[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToPantry(
      user.uid,
      (next) => {
        setItems(next)
        setError(false)
      },
      (err) => {
        console.error('[usePantry] failed:', err)
        setError(true)
      },
    )
  }, [user])

  return { items, error }
}
