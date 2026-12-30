import { useEffect, useState } from 'react'
import { coachNote } from '../lib/cloud'

function readCached(key: string, request: string): string | null {
  try {
    const cached = JSON.parse(localStorage.getItem(key) ?? 'null') as { request: string; note: string } | null
    return cached?.request === request ? cached.note : null
  } catch {
    return null
  }
}

// Claude's wording of the facts, or null while waiting or without signal. It's
// an extra: the facts themselves are always on screen. The same facts are only
// ever paid for once.
export function useCoachNote(uid: string, facts: string[] | null): string | null {
  const request = facts && JSON.stringify(facts)
  const key = `macro:coach-note:${uid}`
  const [fetched, setFetched] = useState<{ request: string; note: string } | null>(null)

  useEffect(() => {
    if (!request || readCached(key, request)) return
    let cancelled = false
    coachNote(JSON.parse(request) as string[])
      .then((note) => {
        if (cancelled) return
        setFetched({ request, note })
        try {
          localStorage.setItem(key, JSON.stringify({ request, note }))
        } catch {
          // Storage is full or off, so it will be asked for again next time.
        }
      })
      .catch((err) => console.warn('[useCoachNote] no note:', err))
    return () => {
      cancelled = true
    }
  }, [key, request])

  if (!request) return null
  return fetched?.request === request ? fetched.note : readCached(key, request)
}
