import { Timestamp } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { TabBar } from '../components/ui/TabBar'
import { useAuth } from '../contexts/AuthContext'
import { useFoods } from '../hooks/useFoods'
import { usePurchaseDraft } from '../hooks/usePurchaseDraft'
import { usePantry } from '../hooks/usePantry'
import { formatShortDate, todayKey } from '../lib/dateKey'
import { defaultMealTypeForNow } from '../lib/mealType'
import { eatNext, isEstimated, mealFor, nextPortion, oldestFirst } from '../lib/pantry/eating'
import { readShared } from '../lib/pantry/readPhotos'
import { bumpFoodUse } from '../lib/repo/foods'
import { addMeal, deleteMeal } from '../lib/repo/meals'
import { removeItem } from '../lib/repo/pantry'
import { settleWrite } from '../lib/repo/settleWrite'
import type { DateKey, Food, Meal, PantryItem } from '../types/firestore'

type Eaten = { item: PantryItem; amount: number; date: DateKey; mealId: string; meal: Omit<Meal, 'id'> }

export default function WhatsIn() {
  const { user, diet } = useAuth()
  const { items, error } = usePantry()
  const { foods } = useFoods()
  const navigate = useNavigate()
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [eaten, setEaten] = useState<Eaten | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const { draft, reading, photos } = usePurchaseDraft(user?.uid)
  const uid = user?.uid
  useEffect(() => {
    if (uid) void readShared(uid)
  }, [uid])
  const unchecked = draft?.rows.length ?? 0

  const next = items ? eatNext(items, diet, todayKey()) : undefined
  // The suggestion goes on top, then oldest first.
  const list = oldestFirst(items ?? []).sort((a, b) => Number(b === next) - Number(a === next))

  const run = async (action: () => Promise<void>, failure: string) => {
    if (busy) return
    setBusy(true)
    setErr(null)
    try {
      await action()
    } catch {
      setErr(failure)
    } finally {
      setBusy(false)
    }
  }

  const eat = (item: PantryItem, food: Food | undefined, amount: number) =>
    run(async () => {
      if (!user) return
      setEaten(null)
      const date = todayKey()
      const meal = mealFor(item, food, amount, defaultMealTypeForNow(), Timestamp.now())
      const mealId = await addMeal(user.uid, date, meal) // also reduces what's left
      setEaten({ item, amount, date, mealId, meal })
      setOpenId(null)
      if (food) void settleWrite(bumpFoodUse(user.uid, food.id)).catch(() => {})
    }, "Couldn't log that, so nothing changed. Try again.")

  const undo = (e: Eaten) =>
    run(async () => {
      if (!user) return
      await deleteMeal(user.uid, e.date, e.mealId, e.meal)
      setEaten(null)
    }, "Couldn't undo that. Try again.")

  const remove = (item: PantryItem) => {
    if (!user || !window.confirm(`Remove ${item.name} from the list? No meal is logged.`)) return
    void run(() => removeItem(user.uid, item.id), "Couldn't remove that. Try again.")
  }

  return (
    <Screen label="What I have in">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Today"
          onClick={() => navigate('/')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>What I have in</div>
        <span style={{ width: 38 }} />
      </div>

      <div className="scroll col gap-10" style={{ flex: 1, padding: `8px 18px ${eaten || err ? 170 : 90}px` }}>
        <button className="btn accent" style={{ flexShrink: 0 }} onClick={() => navigate('/whats-in/add')}>
          {reading
            ? 'Reading your photo…'
            : photos.length > 0
            ? "Couldn't read your photo"
            : unchecked > 0
            ? `Finish checking ${unchecked} ${unchecked === 1 ? 'item' : 'items'}`
            : <><Icon name="plus" size={16} color="#fff" /> Add from a photo</>}
        </button>

        {error && !items && (
          <div className="card muted" style={{ textAlign: 'center' }}>Couldn't load your list. Check your signal and reopen the app.</div>
        )}
        {items?.length === 0 && (
          <div className="card muted" style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, lineHeight: 1.5 }}>
            Nothing here yet. Add a photo or screenshot of a receipt, basket or order, then log
            what you eat with one tap.
          </div>
        )}

        {list.map((item) => {
          const food = foods?.find((f) => f.id === item.foodId)
          return (
            <ItemCard
              key={item.id}
              item={item}
              food={food}
              suggested={item === next}
              open={openId === item.id}
              busy={busy}
              onToggle={() => setOpenId(openId === item.id ? null : item.id)}
              onEat={(amount) => eat(item, food, amount)}
              onRemove={() => remove(item)}
            />
          )
        })}
      </div>

      {(eaten || err) && (
        <div
          className="row spread gap-10"
          role={err ? 'alert' : 'status'}
          style={{
            position: 'absolute', left: 14, right: 14, bottom: 92, zIndex: 5,
            background: 'var(--ink)', color: '#fff', borderRadius: 16,
            padding: '6px 6px 6px 16px', minHeight: 56, fontSize: 13.5, fontWeight: 600,
          }}
        >
          <span>
            {err ?? `${eaten!.amount} ${eaten!.item.unit} added to ${eaten!.meal.type} · ${eaten!.meal.kcal} kcal`}
          </span>
          {eaten && (
            <button
              className="pill"
              disabled={busy}
              onClick={() => undo(eaten)}
              style={{ border: 0, height: 44, padding: '0 16px', background: 'rgba(255,255,255,.16)', color: '#fff', cursor: 'pointer' }}
            >
              Undo
            </button>
          )}
        </div>
      )}

      <TabBar />
    </Screen>
  )
}

function ItemCard({ item, food, suggested, open, busy, onToggle, onEat, onRemove }: {
  item: PantryItem
  food: Food | undefined
  suggested: boolean
  open: boolean
  busy: boolean
  onToggle: () => void
  onEat: (amount: number) => void
  onRemove: () => void
}) {
  const [typed, setTyped] = useState('')
  const { left, unit } = item
  const portion = nextPortion(item, food)
  const half = Math.round(left / 2)
  const amount = Math.round(Number(typed))
  const valid = amount >= 1 && amount <= left

  return (
    <div className="card" style={{ padding: 14, flexShrink: 0 }}>
      <div style={{ fontWeight: 700, fontSize: 15, overflowWrap: 'anywhere' }}>{item.name}</div>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
        {left} {unit} left{left < item.bought && ` of ${item.bought}`} · bought {formatShortDate(item.boughtOn)}
      </div>
      {(suggested || isEstimated(item, food)) && (
        <div className="row gap-6" style={{ marginTop: 8 }}>
          {suggested && <span className="pill chip-protein">Eat this first</span>}
          {isEstimated(item, food) && <span className="pill chip-carbs">Estimated nutrition</span>}
        </div>
      )}
      <div className="row gap-8" style={{ marginTop: 12 }}>
        <button className="btn" disabled={busy} onClick={() => onEat(portion)} style={{ flex: 1.6, padding: '0 10px', fontSize: 14 }}>
          {portion === left ? 'I ate the rest' : 'I ate this'} · {portion} {unit}
        </button>
        <button className="btn ghost" aria-expanded={open} onClick={onToggle} style={{ flex: 1, padding: '0 8px', fontSize: 14 }}>
          Other amount
        </button>
      </div>
      {open && (
        <div className="col gap-8" style={{ marginTop: 8 }}>
          <div className="row gap-8">
            {left > 1 && (
              <button className="btn ghost" disabled={busy} onClick={() => onEat(half)} style={{ padding: '0 8px', fontSize: 14 }}>
                Half · {half} {unit}
              </button>
            )}
            <button className="btn ghost" disabled={busy} onClick={() => onEat(left)} style={{ padding: '0 8px', fontSize: 14 }}>
              All · {left} {unit}
            </button>
          </div>
          <div className="row gap-8">
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min={1}
              max={left}
              aria-label={`Amount of ${item.name} in ${unit}`}
              placeholder={`Amount in ${unit}`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              style={{ flex: 1.6 }}
            />
            <button className="btn" disabled={busy || !valid} onClick={() => onEat(amount)} style={{ flex: 1, height: 44, opacity: valid ? 1 : 0.5 }}>
              Log it
            </button>
          </div>
          {amount > left && (
            <div className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>You have {left} {unit} left.</div>
          )}
          <button
            disabled={busy}
            onClick={onRemove}
            style={{ height: 44, border: 0, background: 'transparent', color: 'var(--danger)', font: 'inherit', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}
          >
            Remove without eating
          </button>
        </div>
      )}
    </div>
  )
}
