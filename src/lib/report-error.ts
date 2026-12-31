import { buildErrorReport, type ErrorSource } from '@/lib/error-report'

/** A page that fails in a loop reports a few times, not for ever. */
const MAX_REPORTS = 5
const sent = new Set<string>()

/** Tells our own server that something broke. Never throws and never waits: reporting must not cause a second problem. */
export function reportError(source: ErrorSource, error: unknown): void {
  const report = buildErrorReport(source, error)
  // An error that never touched our scripts comes from a browser extension or the browser itself.
  if ((source === 'window' || source === 'promise') && report.frames.length === 0) return
  const body = JSON.stringify(report)
  if (sent.size >= MAX_REPORTS || sent.has(body)) return
  sent.add(body)
  fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
}
