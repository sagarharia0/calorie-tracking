import { FirebaseError } from 'firebase/app'
import { Timestamp } from 'firebase/firestore'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useFoods } from '../hooks/useFoods'
import { readPurchase } from '../lib/cloud'
import { addDays, todayKey } from '../lib/dateKey'
import { isPerServing, uniqueFoods } from '../lib/foodLibrary'
import { searchProducts } from '../lib/openfoodfacts'
import { takeSharedPhotos, toJpegs } from '../lib/pantry/photos'
import {
  clearDraft, isComplete, loadDraft, matchProducts, planPurchase, saveDraft, savedFoodFor, toText,
  type Draft, type Nutrition, type Row,
} from '../lib/pantry/purchase'
import { listFoods, newFoodId } from '../lib/repo/foods'
import { savePurchase } from '../lib/repo/pantry'
import type { Food } from '../types/firestore'

const NUTRITION: [keyof Nutrition, string][] = [
  ['kcal', 'kcal'], ['c_g', 'Carbs (g)'], ['p_g', 'Protein (g)'], ['f_g', 'Fat (g)'],
]
const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`

function readError(e: unknown): string {
  if (!navigator.onLine) return 'Reading a photo needs a signal. Try again when you have one.'
  // Messages from our own functions are written to be shown, except the generic ones.
  if (e instanceof FirebaseError) {
    return e.code === 'functions/internal' && e.message !== 'internal'
      ? e.message
      : "Couldn't read that photo. Try again."
  }
  return e instanceof Error ? e.message : "Couldn't read that photo. Try again."
}

export default function AddPurchase() {
  const { user } = useAuth()
  const uid = user?.uid
  const { foods } = useFoods()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const shared = params.has('shared')
  const [draft, setDraft] = useState<Draft | null>(() => (uid ? loadDraft(uid) : null))
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Held in memory only, for "Try again".
  const [photos, setPhotos] = useState<Blob[]>([])

  const change = useCallback((next: (d: Draft | null) => Draft) => {
    if (!uid) return
    // From storage, so a photo still being read isn't lost if this screen closes.
    const updated = next(loadDraft(uid))
    saveDraft(uid, updated)
    setDraft(updated)
  }, [uid])

  const read = useCallback(async (chosen: Blob[]) => {
    if (!uid || chosen.length === 0) return
    setPhotos(chosen)
    setReading(true)
    setErr(null)
    try {
      const library = await listFoods(uid).catch(() => [])
      const { products, date } = await readPurchase({
        images: await toJpegs(chosen),
        savedFoods: uniqueFoods(library).filter((f) => !isPerServing(f)).slice(0, 400).map((f) => f.name),
      })
      setPhotos([])
      if (products.length === 0) {
        setErr("Couldn't find any food in that. Try a clearer photo.")
        return
      }
      const rows = await matchProducts(products, library, searchProducts)
      const today = todayKey()
      const boughtOn = date && date <= today && date >= addDays(today, -60) ? date : today
      change((d) => ({ boughtOn: d?.boughtOn ?? boughtOn, rows: [...(d?.rows ?? []), ...rows] }))
    } catch (e) {
      setErr(readError(e))
    } finally {
      setReading(false)
    }
  }, [uid, change])

  // Arrived from the share menu. Runs once: taking the photos also deletes them.
  const taken = useRef(false)
  useEffect(() => {
    if (!shared || !uid || taken.current) return
    taken.current = true
    void takeSharedPhotos()
      .catch(() => [])
      .then((found) => {
        setParams({}, { replace: true })
        if (found.length > 0) return read(found)
        setErr("The shared photo didn't arrive. Choose it here instead.")
      })
  }, [shared, uid, read, setParams])

  const updateRow = (key: string, patch: Partial<Row>) =>
    change((d) => ({ ...d!, rows: d!.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) }))

  const discard = () => {
    if (!uid || !window.confirm('Discard this list?')) return
    clearDraft(uid)
    setDraft(null)
  }

  const rows = draft?.rows ?? []
  const ready = rows.length > 0 && rows.every(isComplete) && !!draft?.boughtOn && draft.boughtOn <= todayKey()

  const onSave = async () => {
    if (!uid || !draft || !ready || saving || reading) return
    setSaving(true)
    setErr(null)
    try {
      const library = foods ?? (await listFoods(uid).catch(() => []))
      await savePurchase(uid, planPurchase(draft, library, () => newFoodId(uid), Timestamp.now()))
      clearDraft(uid)
      navigate('/whats-in', { replace: true })
    } catch {
      setErr("Couldn't save it. Try again.")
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
        {rows.length > 0 && (
          <label className="card col gap-6" style={{ padding: 14, flexShrink: 0 }}>
            <span className="section-title">Bought on</span>
            <input
              className="input"
              type="date"
              max={todayKey()}
              value={draft!.boughtOn}
              onChange={(e) => change((d) => ({ ...d!, boughtOn: e.target.value }))}
            />
          </label>
        )}

        {rows.map((row) => (
          <RowCard
            key={row.key}
            row={row}
            saved={savedFoodFor(row, foods ?? [])}
            onChange={(patch) => updateRow(row.key, patch)}
            onRemove={() => change((d) => ({ ...d!, rows: d!.rows.filter((r) => r.key !== row.key) }))}
          />
        ))}

        {reading ? (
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
              <button className="btn" style={{ flexShrink: 0 }} onClick={() => read(photos)}>Try again</button>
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
                  const chosen = [...(e.target.files ?? [])]
                  e.target.value = '' // so the same photo can be chosen again
                  void read(chosen)
                }}
              />
            </label>
          </>
        )}

        {rows.length > 0 && (
          <>
            {!ready && (
              <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, textAlign: 'center' }}>
                Fill in any empty names, sizes or nutrition to save.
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
          onChange={(e) => onChange({ name: e.target.value })}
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
        {row.source.kind !== 'estimate' && (
          <button
            className="btn ghost"
            style={{ height: 44, fontSize: 13.5, padding: '0 8px' }}
            onClick={() => onChange({ source: { kind: 'estimate' }, nutrition: row.estimate, edited: false })}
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
