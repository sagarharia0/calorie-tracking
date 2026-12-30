import { Timestamp } from 'firebase/firestore'
import { Fragment, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useFoods } from '../hooks/useFoods'
import { usePurchaseDraft } from '../hooks/usePurchaseDraft'
import { todayKey } from '../lib/dateKey'
import type { Photo } from '../lib/pantry/photos'
import {
  addToDraft, isComplete, planPurchase, removeFromDraft, saveDraft, savedFoodFor, toText,
  type Nutrition, type Row,
} from '../lib/pantry/purchase'
import { discardPhotos, readFailed, readPhotos, readShared, resetRead } from '../lib/pantry/readPhotos'
import { listFoods, newFoodId } from '../lib/repo/foods'
import { savePurchase } from '../lib/repo/pantry'
import type { Food } from '../types/firestore'

const NUTRITION: [keyof Nutrition, string][] = [
  ['kcal', 'kcal'], ['c_g', 'Carbs (g)'], ['p_g', 'Protein (g)'], ['f_g', 'Fat (g)'],
]
const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`

export default function AddPurchase() {
  const { user } = useAuth()
  const uid = user?.uid
  const { foods } = useFoods()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const shared = params.has('shared')
  const { draft, reading, error, photos } = usePurchaseDraft(uid)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const err = saveError ?? error

  // Shared photos, or ones left from a read that was interrupted.
  useEffect(() => {
    if (!uid) return
    void readShared(uid).then((found) => {
      if (!shared) return
      setParams({}, { replace: true })
      if (!found) readFailed("The shared photo didn't arrive. Choose it here instead.")
    })
  }, [shared, uid, setParams])

  const change = (next: Row[]) => {
    if (uid) saveDraft(uid, { rows: next })
  }
  const updateRow = (key: string, patch: Partial<Row>) =>
    change(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const read = (chosen: Photo[]) => {
    setSaveError(null)
    if (uid) void readPhotos(uid, chosen)
  }

  const discardFailed = () => {
    if (uid) void discardPhotos(uid)
  }
  const discard = () => {
    if (!window.confirm('Discard this list?')) return
    change([])
    discardFailed()
    setSaveError(null)
  }

  const rows = draft?.rows ?? []
  const ready = rows.length > 0 && rows.every(isComplete)

  const onSave = async () => {
    if (!uid || !ready || saving || reading) return
    setSaving(true)
    setSaveError(null)
    const library = foods ?? (await listFoods(uid).catch(() => []))
    const write = savePurchase(uid, planPurchase(rows, library, () => newFoodId(uid), Timestamp.now()))
    // Already queued on this phone, so closing the app now can't save it twice.
    removeFromDraft(uid, rows)
    try {
      await write
      resetRead()
      navigate('/whats-in', { replace: true })
    } catch {
      addToDraft(uid, rows)
      setSaveError("Couldn't save it. Try again.")
      setSaving(false)
    }
  }

  return (
    <Screen label="Add what I bought">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to What I have in"
          onClick={() => navigate('/whats-in')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{rows.length > 0 ? 'Check the list' : 'Add what I bought'}</div>
        <span style={{ width: 38 }} />
      </div>

      <div className="scroll col gap-10" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {rows.map((row, i) => (
          <Fragment key={row.key}>
            {row.receipt !== rows[i - 1]?.receipt && (
              <label className="card col gap-6" style={{ padding: 14, flexShrink: 0 }}>
                <span className="section-title">Bought on</span>
                <input
                  className="input"
                  type="date"
                  max={todayKey()}
                  value={row.boughtOn}
                  onChange={(e) =>
                    change(rows.map((r) => (r.receipt === row.receipt ? { ...r, boughtOn: e.target.value } : r)))
                  }
                />
              </label>
            )}
            <RowCard
              row={row}
              saved={savedFoodFor(row, foods ?? [])}
              onChange={(patch) => updateRow(row.key, patch)}
              onRemove={() => change(rows.filter((r) => r.key !== row.key))}
            />
          </Fragment>
        ))}

        {saving ? (
          <div className="card" role="status" style={{ textAlign: 'center', fontWeight: 600, flexShrink: 0 }}>Saving…</div>
        ) : reading ? (
          <div className="card" role="status" style={{ textAlign: 'center', fontWeight: 600, flexShrink: 0 }}>
            Reading your photo…
            <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>This can take a minute. Keep the app open.</div>
          </div>
        ) : (
          <>
            {err && (
              <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600, flexShrink: 0 }}>{err}</div>
            )}
            {err && photos.length > 0 && (
              <div className="row gap-8" style={{ flexShrink: 0 }}>
                <button className="btn" onClick={() => read(photos)}>Try again</button>
                <button className="btn ghost" onClick={discardFailed}>Discard photo</button>
              </div>
            )}
            {rows.length === 0 && (
              <div className="card muted" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.5, flexShrink: 0 }}>
                Use a photo or screenshot of a receipt, basket or order. You check the list before
                anything is saved, and the photo isn't kept in Macro.
              </div>
            )}
            <label className={`btn ${rows.length > 0 ? 'ghost' : 'accent'}`} style={{ cursor: 'pointer', flexShrink: 0 }}>
              <Icon name="plus" size={16} /> {rows.length > 0 ? 'Add another photo' : 'Choose photos'}
              <input
                type="file"
                accept="image/*"
                multiple
                style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
                onChange={(e) => {
                  const chosen = [...(e.target.files ?? [])].map((blob) => ({ blob }))
                  e.target.value = '' // so the same photo can be chosen again
                  read(chosen)
                }}
              />
            </label>
          </>
        )}

        {rows.length > 0 && (
          <>
            {!ready && (
              <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, textAlign: 'center' }}>
                Fill in any empty dates, names, sizes or nutrition to save.
              </div>
            )}
            <button
              className="btn accent"
              disabled={!ready || saving || reading}
              onClick={onSave}
              style={{ flexShrink: 0, opacity: ready && !saving && !reading ? 1 : 0.5 }}
            >
              {saving ? 'Saving…' : `Save ${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}
            </button>
            <button
              disabled={saving || reading}
              onClick={discard}
              style={{ height: 44, flexShrink: 0, border: 0, background: 'transparent', color: 'var(--danger)', font: 'inherit', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}
            >
              Discard list
            </button>
          </>
        )}
      </div>
    </Screen>
  )
}

function RowCard({ row, saved, onChange, onRemove }: {
  row: Row
  saved: Food | undefined
  onChange: (patch: Partial<Row>) => void
  onRemove: () => void
}) {
  const [editing, setEditing] = useState(false)
  const nutrition = saved && !row.edited ? toText(saved.per100g) : row.nutrition
  const estimated = !row.edited && (saved ? !!saved.estimated : row.source.kind === 'estimate')
  const from = row.edited
    ? saved ? `Your numbers. Also corrects saved food: ${saved.name}` : 'Your numbers'
    : saved
      ? `Saved food: ${saved.name}`
      : row.source.kind === 'off'
        ? `Open Food Facts: ${row.source.name}`
        : null

  return (
    <div className="card col gap-10" style={{ padding: 14, flexShrink: 0 }}>
      <div className="row gap-8">
        <input
          className="input"
          aria-label="Product name"
          value={row.name}
          // The diets it fits were judged from the old name, so don't rely on them.
          onChange={(e) => onChange({ name: e.target.value, suits: [] })}
        />
        <button
          className="pill"
          aria-label={`Leave out ${row.name}`}
          onClick={onRemove}
          style={{ border: 0, width: 44, height: 44, padding: 0, justifyContent: 'center', flexShrink: 0, cursor: 'pointer' }}
        >
          <Icon name="trash" size={16} />
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 1fr', gap: 8 }}>
        <Field label="How many">
          <input className="input" type="number" inputMode="decimal" min={0} step="any" value={row.packs} onChange={(e) => onChange({ packs: e.target.value })} />
        </Field>
        <Field label="Size of each">
          <input className="input" type="number" inputMode="decimal" min={0} step="any" value={row.size} onChange={(e) => onChange({ size: e.target.value, sizeEstimated: false })} />
        </Field>
        <Field label="Unit">
          <select className="input" value={row.unit} onChange={(e) => onChange({ unit: e.target.value as Row['unit'] })}>
            <option value="g">g</option>
            <option value="ml">ml</option>
          </select>
        </Field>
      </div>

      <div className="muted tnum" style={{ fontSize: 12.5, fontWeight: 600 }}>
        {nutrition.kcal} kcal · {nutrition.c_g}g carbs · {nutrition.p_g}g protein · {nutrition.f_g}g fat per 100 {row.unit}
        {from && <div style={{ marginTop: 2, overflowWrap: 'anywhere' }}>{from}</div>}
      </div>

      <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
        {estimated && <span className="pill chip-carbs">Estimated nutrition</span>}
        {row.sizeEstimated && <span className="pill chip-carbs">Estimated size</span>}
        {row.pricePence && <span className="pill">{pounds(row.pricePence)}</span>}
      </div>

      {editing && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {NUTRITION.map(([k, label]) => (
            <Field key={k} label={label}>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={nutrition[k]}
                onChange={(e) => onChange({ edited: true, nutrition: { ...nutrition, [k]: e.target.value } })}
              />
            </Field>
          ))}
        </div>
      )}
      <div className="row gap-8">
        {!editing && (
          <button className="btn ghost" style={{ height: 44, fontSize: 13.5, padding: '0 8px' }} onClick={() => setEditing(true)}>
            Edit nutrition
          </button>
        )}
        {(saved || row.source.kind === 'off') && (
          <button
            className="btn ghost"
            style={{ height: 44, fontSize: 13.5, padding: '0 8px' }}
            onClick={() => onChange({
              source: { kind: 'estimate' },
              nutrition: row.estimate,
              edited: false,
              ...(saved ? { rejected: [...(row.rejected ?? []), saved.id] } : {}),
            })}
          >
            Wrong match
          </button>
        )}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="col gap-4" style={{ minWidth: 0 }}>
      <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  )
}
