import { answer, handle, requireSameOrigin } from '@/server/account'
import { auth, CLIENT_ADDRESS_HEADER } from '@/server/auth'
import { clientAddress, readText } from '@/server/request-guard'

/** The only parts of Better Auth that can be reached. The rest (social sign-in, changing the email) is not in the app. */
const OPEN = new Set(['sign-up/email', 'sign-in/email', 'sign-out', 'change-password', 'delete-user'])
const MAX_BODY_BYTES = 10_000

export function POST(request: Request, { params }: RouteContext<'/api/auth/[...all]'>) {
  return handle('Accounts', async () => {
    requireSameOrigin(request)
    const { all } = await params
    const endpoint = all.join('/')
    if (!OPEN.has(endpoint)) return answer({ message: 'Not found' }, { status: 404 })
    const body = await readText(request, MAX_BODY_BYTES)
    const headers = new Headers(request.headers)
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(request))
    // The endpoint as we read it, not as it was written: Better Auth counts tries by the path's exact letters.
    const url = new URL(`/api/auth/${endpoint}`, request.url)
    const response = await auth().handler(new Request(url, { method: 'POST', headers, body: body || null }))
    response.headers.set('Cache-Control', 'no-store')
    return response
  })
}
