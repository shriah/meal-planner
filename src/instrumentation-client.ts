// Next.js runs this in the browser before the app starts.
import { z } from 'zod'
import { reportError } from '@/lib/report-error'

// Zod otherwise tries `new Function` once to see if it may, which the content policy refuses and the console reports.
z.config({ jitless: true })

window.addEventListener('error', (event) => reportError('window', event.error))
window.addEventListener('unhandledrejection', (event) => reportError('promise', event.reason))
