// What an error report may hold. Shared by the browser, which builds it, and the route, which checks it again.
// It never has the error's message, the page address or anything typed: a message can quote a dish name.
import { z } from 'zod'

/** Where the error was caught. */
export const ERROR_SOURCES = ['page', 'app', 'database', 'window', 'promise'] as const
export type ErrorSource = (typeof ERROR_SOURCES)[number]

const MAX_FRAMES = 10
// A position in one of our own built script files, whose names are made by the build.
const FRAME = /\/_next\/static\/((?:[\w~.%-]+\/)*[\w~.%-]+\.js:\d+:\d+)/g

export const errorReportSchema = z.strictObject({
  source: z.enum(ERROR_SOURCES),
  /** The kind of error ("TypeError"), only when it reads like a name in code. */
  name: z.string().regex(/^[A-Za-z]{1,40}$/),
  /** Next.js's own reference for an error thrown on the server. */
  digest: z.string().regex(/^[\w@-]{1,64}$/).optional(),
  frames: z.array(z.string().max(200).regex(/^[\w~.%/-]+\.js:\d+:\d+$/)).max(MAX_FRAMES),
})
export type ErrorReport = z.infer<typeof errorReportSchema>

export function buildErrorReport(source: ErrorSource, error: unknown): ErrorReport {
  if (!(error instanceof Error)) return { source, name: 'NotAnError', frames: [] }
  const { name, digest } = errorReportSchema.shape
  const frames = [...(error.stack ?? '').matchAll(FRAME)].map((m) => m[1]).filter((f) => f.length <= 200)
  const reference = 'digest' in error ? digest.safeParse(error.digest).data : undefined
  return {
    source,
    name: name.safeParse(error.name).data ?? 'Error',
    ...(reference ? { digest: reference } : {}),
    frames: frames.slice(0, MAX_FRAMES),
  }
}
