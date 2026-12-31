import { Resvg } from '@resvg/resvg-js'
import satori from 'satori'
import { readFileSync } from 'fs'
import { join } from 'path'
import { RequestRefused, createRateLimit, readJson, refusalResponse } from '@/server/request-guard'
import { EXPORT_LIMITS, exportPlanSchema } from '@/services/export-schema'
import { buildPlanElement } from '@/services/export-template'

// Load font once at module scope (cached across requests)
const fontData = readFileSync(join(process.cwd(), 'public/fonts/inter-regular.woff'))

const checkRate = createRateLimit({ perClient: 10, perInstance: 60 })

export async function POST(request: Request) {
  try {
    await checkRate(request)
    const payload = await readJson(request, exportPlanSchema, EXPORT_LIMITS.bodyBytes)

    // No height: Satori measures the content.
    const svg = await satori(buildPlanElement(payload), {
      width: 390,
      fonts: [{ name: 'Inter', data: fontData, weight: 400, style: 'normal' }],
    })
    const png = new Resvg(svg).render().asPng()

    const weekSlug = payload.weekLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    return new Response(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Content-Disposition': `attachment; filename="meal-plan${weekSlug && `-${weekSlug}`}.png"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    if (err instanceof RequestRefused) return refusalResponse(err)
    // Not the message: a drawing error can quote the text it was drawing.
    const where = err instanceof Error ? err.stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 5).join('\n') : undefined
    console.error('Export failed:', err instanceof Error ? err.name : typeof err, where)
    return Response.json({ error: 'The image could not be made. Try again.' }, { status: 500 })
  }
}
