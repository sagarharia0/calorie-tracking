const CONFIRM_MS = 2500

// Firestore applies writes to the local cache at once and syncs them later,
// but the returned promise only resolves on server confirmation, so awaiting
// it hangs with no signal. Wait briefly to surface real errors, then move on.
export async function settleWrite(write: Promise<unknown>): Promise<void> {
  write.catch((err) => console.error('[firestore] write failed:', err))
  if (!navigator.onLine) return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      write,
      new Promise((resolve) => {
        timer = setTimeout(resolve, CONFIRM_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
