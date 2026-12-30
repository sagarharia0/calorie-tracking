import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useWorkouts } from '../hooks/useWorkouts'
import { dateKey, formatYearDate } from '../lib/dateKey'
import { deleteWorkouts, saveWorkouts } from '../lib/repo/workouts'
import { EXERCISES, getExercise } from '../lib/training/plan'
import {
  NotStrongExport, isImported, parseStrong, rememberChoices, startingChoices, toWorkouts,
  type ImportChoices, type StrongExport, type Unit,
} from '../lib/training/strongImport'

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

export default function ImportStrong() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { workouts, error } = useWorkouts()
  const [parsed, setParsed] = useState<StrongExport | null>(null)
  const [choices, setChoices] = useState<ImportChoices>({ matches: {}, unit: 'kg', dumbbells: 'each' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const all = useMemo(() => (parsed ? toWorkouts(parsed, choices) : []), [parsed, choices])
  if (!user) return null

  const existing = new Set(workouts?.map((w) => w.id))
  const imported = [...existing].filter(isImported)
  const fresh = all.filter((w) => !existing.has(w.id))
  const hasDumbbells = Object.values(choices.matches).some((id) => id && getExercise(id)?.perDumbbell)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setErr(null)
    setDone(null)
    setParsed(null)
    try {
      const next = parseStrong(await file.text())
      setParsed(next)
      setChoices(startingChoices(user.uid, next))
    } catch (e) {
      setErr(e instanceof NotStrongExport
        ? "This doesn't look like a Strong export. In Strong, set the language to English, then export your data from its settings."
        : "Couldn't read that file. Try choosing it again.")
    }
  }

  const run = async (work: () => Promise<void>, success: string, failure: string) => {
    setBusy(true)
    setErr(null)
    try {
      await work()
      setParsed(null)
      setDone(success)
    } catch {
      setErr(failure)
    } finally {
      setBusy(false)
    }
  }

  const onImport = () =>
    run(
      async () => {
        rememberChoices(user.uid, choices) // first, in case the app is closed while saving
        await saveWorkouts(user.uid, fresh)
      },
      `${count(fresh.length, 'workout')} imported.`,
      "Couldn't save the import. Try again: nothing will be added twice.",
    )

  const onRemove = () => {
    if (!window.confirm(`Remove ${count(imported.length, 'imported workout')}? Workouts you logged in this app stay.`)) return
    void run(
      () => deleteWorkouts(user.uid, imported),
      'Imported workouts removed.',
      "Couldn't remove them. Try again.",
    )
  }

  return (
    <Screen label="Import from Strong">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Settings"
          onClick={() => navigate('/settings')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Import from Strong</div>
        <div style={{ width: 38 }} />
      </div>

      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        <div className="col gap-14">
          {(err ?? (error && !workouts)) && (
            <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
              {err ?? "Couldn't load your workout history, which is needed to avoid importing twice."}
            </div>
          )}
          {done && (
            <div className="card" role="status">
              <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>{done}</div>
              <button className="btn accent" onClick={() => navigate('/train')}>Go to Train</button>
            </div>
          )}

          <div className="card">
            <div style={{ fontSize: 13.5, fontWeight: 500, lineHeight: 1.45, marginBottom: 12 }}>
              In Strong, open Settings and export your data. Then choose the file here. Nothing is saved until you've checked it.
            </div>
            <label className={`btn ${parsed || done ? 'ghost' : 'accent'}`} style={{ cursor: 'pointer', position: 'relative' }}>
              {parsed ? 'Choose a different file' : 'Choose file'}
              <input
                type="file"
                aria-label="Strong export file"
                accept=".csv,text/csv,text/comma-separated-values,text/plain,application/vnd.ms-excel"
                disabled={busy}
                onChange={(e) => {
                  void onFile(e.target.files?.[0])
                  e.target.value = '' // so the same file can be chosen again
                }}
                style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0 }}
              />
            </label>
          </div>

          {parsed && (
            <>
              <Summary parsed={parsed} total={all.length} fresh={fresh.length} />
              {fresh.length > 0 && (
                <>
                  {!parsed.unitKnown && (
                    <Choice<Unit>
                      title="Weights in Strong are in"
                      help="The file doesn't say. Check the heaviest weights below look right."
                      options={[['kg', 'kg'], ['lb', 'lb']]}
                      value={choices.unit}
                      onPick={(unit) => setChoices({ ...choices, unit })}
                    />
                  )}
                  {hasDumbbells && (
                    <Choice<ImportChoices['dumbbells']>
                      title="When you used two dumbbells, you entered"
                      help="Matched exercises are saved as the weight of one. Any kept under their own name stay as you entered them."
                      options={[['each', 'One dumbbell'], ['both', 'Both added up']]}
                      value={choices.dumbbells}
                      onPick={(dumbbells) => setChoices({ ...choices, dumbbells })}
                    />
                  )}
                  <Matches
                    parsed={parsed}
                    choices={choices}
                    onMatch={(name, id) => setChoices({ ...choices, matches: { ...choices.matches, [name]: id } })}
                  />
                  <button className="btn accent" disabled={busy || !workouts} onClick={onImport}>
                    {busy ? 'Importing…' : workouts ? `Import ${count(fresh.length, 'workout')}` : 'Loading…'}
                  </button>
                </>
              )}
            </>
          )}

          {!parsed && imported.length > 0 && (
            <button className="btn ghost" style={{ color: 'var(--danger)' }} disabled={busy} onClick={onRemove}>
              Remove {count(imported.length, 'imported workout')}
            </button>
          )}
        </div>
      </div>
    </Screen>
  )
}

function Summary({ parsed, total, fresh }: { parsed: StrongExport; total: number; fresh: number }) {
  const { workouts, warmUps, withoutReps, unreadable } = parsed
  const lines = [
    total > fresh && fresh > 0 && `${count(total - fresh, 'workout')} already imported, so left alone.`,
    warmUps > 0 && `${count(warmUps, 'warm-up set')} left out.`,
    withoutReps > 0 && `${count(withoutReps, 'set')} without reps left out, such as planks and runs.`,
    unreadable > 0 && `${count(unreadable, 'row')} couldn't be read, so left out.`,
  ].filter((l) => l !== false)
  return (
    <div className="card">
      <div style={{ fontSize: 20, fontWeight: 800 }}>
        {total === 0 ? 'No workouts found' : fresh === 0 ? 'Nothing new to import' : count(fresh, 'new workout')}
      </div>
      {total > 0 && (
        <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
          File covers {formatYearDate(dateKey(workouts[0].startedAt))} to {formatYearDate(dateKey(workouts[workouts.length - 1].startedAt))}
        </div>
      )}
      {total > 0 && fresh === 0 && (
        <div style={{ fontSize: 13, fontWeight: 500, marginTop: 8 }}>All {count(total, 'workout')} are already here.</div>
      )}
      {lines.map((l) => <div key={l} style={{ fontSize: 13, fontWeight: 500, marginTop: 8 }}>{l}</div>)}
    </div>
  )
}

function Choice<T extends string>({ title, help, options, value, onPick }: {
  title: string
  help: string
  options: [T, string][]
  value: T
  onPick: (v: T) => void
}) {
  return (
    <div className="card" role="group" aria-label={title}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 500, margin: '2px 0 10px' }}>{help}</div>
      <div className="row gap-8">
        {options.map(([v, label]) => (
          <button
            key={v}
            className="pill"
            aria-pressed={v === value}
            onClick={() => onPick(v)}
            style={{
              flex: 1, justifyContent: 'center', height: 44, border: 0, cursor: 'pointer',
              ...(v === value ? { background: 'var(--ink)', color: '#fff' } : {}),
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Matches({ parsed, choices, onMatch }: {
  parsed: StrongExport
  choices: ImportChoices
  onMatch: (name: string, id: string | null) => void
}) {
  return (
    <div className="card">
      <div style={{ fontSize: 14, fontWeight: 700 }}>Check the exercises</div>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 500, margin: '2px 0 4px', lineHeight: 1.4 }}>
        Matched ones carry on in your plan, with targets based on your last session. The rest keep their Strong name.
      </div>
      {parsed.exercises.map((e) => (
        <div key={e.name} style={{ padding: '12px 0', borderTop: '1px solid var(--hairline)' }}>
          <div className="row spread gap-8" style={{ marginBottom: 6, alignItems: 'baseline' }}>
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>{e.name}</span>
            <span className="muted tnum" style={{ flexShrink: 0, fontSize: 12, fontWeight: 600 }}>
              {count(e.sets, 'set')}{e.topWeight > 0 && ` · up to ${Math.round(e.topWeight * 10) / 10} ${e.unit ?? choices.unit}`}
            </span>
          </div>
          <select
            className="input"
            aria-label={`Match ${e.name}`}
            value={choices.matches[e.name] ?? ''}
            onChange={(ev) => onMatch(e.name, ev.target.value || null)}
          >
            <option value="">Keep as its own exercise</option>
            {EXERCISES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
      ))}
    </div>
  )
}
