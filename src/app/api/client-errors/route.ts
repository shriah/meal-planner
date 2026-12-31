import { errorReportSchema } from '@/lib/error-report'
import { RequestRefused, createRateLimit, readJson, refusalResponse } from '@/server/request-guard'

const checkRate = createRateLimit({ perClient: 20, perInstance: 200 })

/** Writes a browser's error report to the server log, and nowhere else. */
export async function POST(request: Request) {
  try {
    await checkRate(request)
    const report = await readJson(request, errorReportSchema, 4_000)
    console.error('Client error:', JSON.stringify(report))
    return new Response(null, { status: 204 })
  } catch (err) {
    if (err instanceof RequestRefused) return refusalResponse(err)
    throw err
  }
}
