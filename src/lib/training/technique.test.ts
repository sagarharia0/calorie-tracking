import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { EXERCISES } from './plan'
import { cueForSet, getTechnique } from './technique'

const files = readdirSync('src/assets/technique')
const credits = readFileSync('docs/image-credits.md', 'utf8')

it.each(EXERCISES.map((e) => e.id))('%s has short cues, mistakes and a source', (id) => {
  const t = getTechnique(id)!
  expect([3, 4]).toContain(t.cues.length)
  for (const c of t.cues) expect(c.text.split(/\s+/).length, c.text).toBeLessThanOrEqual(8)
  expect([1, 2]).toContain(t.mistakes.length)
  expect(credits).toContain(t.source.url)
})

it('ships exactly the pictures it uses', () => {
  const used = EXERCISES.filter((e) => getTechnique(e.id)?.picture)
    .flatMap((e) => [`${e.id}-start.webp`, `${e.id}-end.webp`])
  expect(files.filter((f) => f.endsWith('.webp')).sort()).toEqual(used.sort())
})

it('moves to the next cue with each set, and starts again', () => {
  const t = getTechnique('squat')!
  expect([0, 1, 4].map((n) => cueForSet(t, n).part)).toEqual(['Set-up', 'Grip', 'Set-up'])
})

it('has nothing for exercises added by name', () => {
  expect(getTechnique('custom:hip thrust')).toBeUndefined()
  expect(getTechnique('constructor')).toBeUndefined()
})
