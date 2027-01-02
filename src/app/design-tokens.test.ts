import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { formatHex, wcagContrast } from 'culori'
import { describe, expect, it } from 'vitest'
import { TOKEN_HEX } from '@/lib/token-hex'

const SRC = path.resolve(__dirname, '..')
const light = /:root \{([^}]*)\}/.exec(readFileSync(path.join(__dirname, 'globals.css'), 'utf8'))?.[1] ?? ''
const TOKENS = new Map([...light.matchAll(/--([\w-]+): (oklch\([^)]*\));/g)].map(([, name, value]) => [name, value]))

function token(name: string): string {
  const value = TOKENS.get(name)
  if (value === undefined) throw new Error(`globals.css has no colour token --${name}`)
  return value
}

const MEALS = ['breakfast', 'lunch', 'dinner']
const STATUSES = ['warning', 'success', 'info']
const MEAL_FILLS = MEALS.flatMap((m) => [m, `${m}-strong`])
const PAGE = ['background', 'card']

/** [what is drawn, what it is drawn on] */
const TEXT: [string, string][] = [
  ...[...PAGE, 'muted', 'secondary', 'accent', ...MEAL_FILLS].flatMap((fill): [string, string][] => [['foreground', fill], ['muted-foreground', fill]]),
  ...[...PAGE, 'accent'].map((fill): [string, string] => ['primary-strong', fill]),
  ...PAGE.map((fill): [string, string] => ['destructive', fill]),
  ['primary-foreground', 'primary'],
  ['accent-foreground', 'accent'],
  ['secondary-foreground', 'secondary'],
  ...MEALS.flatMap((m): [string, string][] => [[`${m}-ink`, m], [`${m}-ink`, `${m}-strong`], ['warning-ink', m]]),
  ...STATUSES.flatMap((s) => [s, ...PAGE].map((fill): [string, string] => [`${s}-ink`, fill])),
]

const CONTROLS: [string, string][] = [
  ...['input', 'ring', 'primary-strong'].flatMap((c) => PAGE.map((fill): [string, string] => [c, fill])),
  ...STATUSES.flatMap((s) => [s, ...PAGE].map((fill): [string, string] => [`${s}-line`, fill])),
  // The edge of a meal that breaks a rule.
  ...MEALS.map((m): [string, string] => ['warning-line', m]),
]

describe('colour tokens', () => {
  it.each(TEXT)('%s can be read on %s', (ink, fill) => {
    expect(wcagContrast(token(ink), token(fill))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(CONTROLS)('%s can be seen on %s', (line, fill) => {
    expect(wcagContrast(token(line), token(fill))).toBeGreaterThanOrEqual(3)
  })

  it.each(Object.entries(TOKEN_HEX))('the hex value of %s is its token', (name, hex) => {
    expect(hex).toBe(formatHex(token(name)))
  })
})

describe('components', () => {
  const PALETTE = /\b(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|olive)-\d{2,3}\b/
  const VALUE = /['"`[\s]#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})['"`\];\s]|\b(?:oklch|oklab|rgba?|hsla?)\(/i

  it('recognises a palette shade and a colour value', () => {
    expect('border-2 border-amber-400').toMatch(PALETTE)
    for (const value of ["color: '#fef9c3'", "'1px solid #e5e5e5'", 'bg-[#fff]', 'rgb(0 0 0)']) expect(value).toMatch(VALUE)
  })

  it('name colours by token, never by shade or value', () => {
    const files = ['app', 'components', 'services'].flatMap((dir) =>
      readdirSync(path.join(SRC, dir), { recursive: true, encoding: 'utf8' }).map((file) => path.join(dir, file)))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    expect(files.length).toBeGreaterThan(50)

    const found = files.flatMap((file) => readFileSync(path.join(SRC, file), 'utf8').split('\n').flatMap((line, i) =>
      PALETTE.test(line) || VALUE.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : []))
    expect(found).toEqual([])
  })
})
