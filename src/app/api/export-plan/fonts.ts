import { readFileSync } from 'fs'
import { join } from 'path'
import type { SatoriOptions } from 'satori'

type Font = SatoriOptions['fonts'][number]

const read = (name: string, path: string): Font => ({ name, data: readFileSync(path), weight: 400, style: 'normal' })

/** Reads a font at its first use, and keeps it for the requests after it. */
function once(load: () => Font): () => Font {
  let font: Font | undefined
  return () => (font ??= load())
}

// Each path is written out whole: the build reads them to decide which files go with the deployed function.
const latin = once(() => read('Inter', join(process.cwd(), 'public/fonts/inter-regular.woff')))

/** Fonts for the scripts dish names are written in, beside Latin. */
const SCRIPT_FONTS: readonly { uses: RegExp; font: () => Font }[] = [
  { uses: /\p{Script=Devanagari}/u, font: once(() => read('Noto Sans Devanagari', join(process.cwd(), 'public/fonts/noto-sans-devanagari.woff'))) },
  { uses: /\p{Script=Bengali}/u, font: once(() => read('Noto Sans Bengali', join(process.cwd(), 'public/fonts/noto-sans-bengali.woff'))) },
  { uses: /\p{Script=Gujarati}/u, font: once(() => read('Noto Sans Gujarati', join(process.cwd(), 'public/fonts/noto-sans-gujarati.woff'))) },
  { uses: /\p{Script=Gurmukhi}/u, font: once(() => read('Noto Sans Gurmukhi', join(process.cwd(), 'public/fonts/noto-sans-gurmukhi.woff'))) },
  { uses: /\p{Script=Oriya}/u, font: once(() => read('Noto Sans Oriya', join(process.cwd(), 'public/fonts/noto-sans-oriya.woff'))) },
  { uses: /\p{Script=Tamil}/u, font: once(() => read('Noto Sans Tamil', join(process.cwd(), 'public/fonts/noto-sans-tamil.woff'))) },
  { uses: /\p{Script=Telugu}/u, font: once(() => read('Noto Sans Telugu', join(process.cwd(), 'public/fonts/noto-sans-telugu.woff'))) },
  { uses: /\p{Script=Kannada}/u, font: once(() => read('Noto Sans Kannada', join(process.cwd(), 'public/fonts/noto-sans-kannada.woff'))) },
  { uses: /\p{Script=Malayalam}/u, font: once(() => read('Noto Sans Malayalam', join(process.cwd(), 'public/fonts/noto-sans-malayalam.woff'))) },
]

/** The fonts needed to draw `text`: Satori takes a letter the first one lacks from the others. */
export function fontsFor(text: string): Font[] {
  return [latin(), ...SCRIPT_FONTS.filter(({ uses }) => uses.test(text)).map(({ font }) => font())]
}
