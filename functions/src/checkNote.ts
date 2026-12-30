// Claude words the note but must not do sums, so every number in it has to be
// one it was given.
const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

const numbersIn = (text: string): string[] => [
  ...(text.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n))),
  ...(text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => {
    const i = WORDS.indexOf(w)
    return i < 0 ? [] : [String(i + 2)]
  }),
]

const MAX_CHARS = 500

// The tidied note, or null if it can't be trusted.
export function checkNote(raw: string, facts: string[]): string | null {
  const note = raw.replace(/\s+/g, ' ').trim()
  if (!note || note.length > MAX_CHARS) return null
  const known = new Set(numbersIn(facts.join(' ')))
  return numbersIn(note).every((n) => known.has(n)) ? note : null
}
