import { answer, handle, requireSameOrigin } from '@/server/account'
import { linkPurpose, requestLink } from '@/server/account-links'
import { auth, CLIENT_ADDRESS_HEADER } from '@/server/auth'
import { inEvenTime } from '@/server/even-time'
import { clientAddress, readText } from '@/server/request-guard'

/** The only parts of Better Auth that can be reached. The rest (social sign-in, changing the email) is not in the app. */
const OPEN = new Set(['sign-up/email', 'sign-in/email', 'sign-out', 'change-password', 'delete-user', 'request-password-reset', 'reset-password'])
/** Those anybody can ask about an address they do not own. */
const EVEN = new Set(['sign-up/email', 'sign-in/email', 'request-password-reset'])
const MAX_BODY_BYTES = 10_000

export function POST(request: Request, { params }: RouteContext<'/api/auth/[...all]'>) {
  return handle('Accounts', async () => {
    requireSameOrigin(request)
    const path = (await params).all.join('/')
    if (!OPEN.has(path)) return answer({ message: 'Not found' }, { status: 404 })
    const body = await readText(request, MAX_BODY_BYTES)
    const headers = new Headers(request.headers)
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(request))
    // The body is written anew for some, so its stated length may be wrong.
    headers.delete('content-length')
    const ask = (text: string) => auth().handler(new Request(request.url, { method: 'POST', headers, body: text || null }))

    const purpose = linkPurpose(path)
    const work = () => (purpose ? requestLink(purpose, request, body, (fields) => ask(JSON.stringify(fields))) : ask(body))
    const response = await (EVEN.has(path) ? inEvenTime(work) : work())
    response.headers.set('Cache-Control', 'no-store')
    return response
  })
}
