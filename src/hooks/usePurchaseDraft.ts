import { useMemo, useSyncExternalStore } from 'react'
import { onDraftChange, parseDraft, storedDraft } from '../lib/pantry/purchase'
import { onReadState, readState } from '../lib/pantry/readPhotos'

// The list waiting to be checked, and any photo being read. Both outlive the
// screen, so every screen showing them sees the same thing.
export function usePurchaseDraft(uid: string | undefined) {
  const stored = useSyncExternalStore(onDraftChange, () => (uid ? storedDraft(uid) : null))
  const draft = useMemo(() => parseDraft(stored), [stored])
  return { draft, ...useSyncExternalStore(onReadState, readState) }
}
