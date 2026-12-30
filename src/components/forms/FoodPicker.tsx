import { useMemo } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { isPerServing, searchFoods } from '../../lib/foodLibrary'
import { markFoodAsGood, unmarkFoodAsGood } from '../../lib/repo/foods'
import type { Food } from '../../types/firestore'

// Inline picker rendered beneath an item-name input. When `open` is true:
//   - empty `query` → list of recent foods (top 6)
//   - non-empty `query` → any-word, typo-tolerant matches (searchFoods)
// Picks fire onPick(food). The buttons use onMouseDown + preventDefault so
// the parent input doesn't blur before the click registers.
export function FoodPicker({
  foods,
  loadError,
  query,
  open,
  onPick,
}: {
  foods: Food[] | null
  loadError: boolean
  query: string
  open: boolean
  onPick: (f: Food) => void
}) {
  const { user } = useAuth()
  const results = useMemo(
    () => (open && foods ? searchFoods(foods, query, query.trim() ? 8 : 6) : []),
    [foods, query, open],
  )

  if (!open) return null

  const isRecents = query.trim().length === 0
  const showSearchError = loadError && !foods
  const showEmpty = !!foods && results.length === 0 && isRecents
  const showNoMatches = !!foods && results.length === 0 && !isRecents

  if (!showEmpty && !showNoMatches && !showSearchError && results.length === 0) return null

  return (
    <div className="col gap-6" style={{ marginTop: 10 }}>
      <div
        className="muted"
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
        }}
      >
        {isRecents ? 'Recent' : 'Matches'}
      </div>
      {showEmpty ? (
        <div
          className="muted"
          style={{ fontSize: 12, fontWeight: 500, padding: '4px 2px', lineHeight: 1.45 }}
        >
          No saved foods yet. Fill the row and your library starts here.
        </div>
      ) : showNoMatches ? (
        <div
          className="muted"
          style={{ fontSize: 12, fontWeight: 500, padding: '4px 2px' }}
        >
          No matches in your library.
        </div>
      ) : showSearchError ? (
        <div
          className="muted"
          style={{ fontSize: 12, fontWeight: 500, padding: '4px 2px' }}
        >
          Search unavailable — check console for details.
        </div>
      ) : (
        <div className="col gap-6">
          {results.map((f) => (
            <PickerRow
              key={f.id}
              f={f}
              onPick={() => onPick(f)}
              onToggleGood={async () => {
                if (!user) return
                try {
                  if (f.goodFood) await unmarkFoodAsGood(user.uid, f.id)
                  else await markFoodAsGood(user.uid, f.id, { markedBy: 'user' })
                } catch (err) {
                  console.error('[FoodPicker] star failed:', err)
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function PickerRow({ f, onPick, onToggleGood }: { f: Food; onPick: () => void; onToggleGood: () => Promise<void> }) {
  const isGood = !!f.goodFood
  const per = isPerServing(f) ? 'serving' : f.defaultServing?.unit === 'ml' ? '100ml' : '100g'

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        border: '1px solid var(--hairline)',
        background: 'var(--surface-2)',
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <button
        onMouseDown={(e) => {
          e.preventDefault()
          onPick()
        }}
        style={{
          flex: 1,
          textAlign: 'left',
          border: 0,
          background: 'transparent',
          padding: '10px 12px',
          cursor: 'pointer',
          minWidth: 0,
        }}
      >
        <div className="row spread aic" style={{ gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {f.name}
          </div>
          <div className="muted tnum" style={{ fontSize: 11, fontWeight: 600, flexShrink: 0 }}>
            {f.estimated && 'est. '}{Math.round(f.per100g.kcal)} kcal/{per}
            {f.useCount > 0 && ` · ${f.useCount}×`}
          </div>
        </div>
      </button>
      <button
        onMouseDown={(e) => {
          e.preventDefault()
          // Fire and forget — the live foods subscription updates the star.
          void onToggleGood()
        }}
        aria-label={isGood ? 'Remove from Good Foods' : 'Mark as Good Food'}
        title={isGood ? 'Remove from Good Foods' : 'Mark as Good Food'}
        style={{
          width: 38,
          border: 0,
          borderLeft: '1px solid var(--hairline)',
          background: isGood ? 'var(--accent)' : 'transparent',
          color: isGood ? '#fff' : 'var(--ink-3)',
          fontSize: 14,
          fontWeight: 700,
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        {isGood ? '★' : '☆'}
      </button>
    </div>
  )
}
