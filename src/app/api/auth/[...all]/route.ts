import { answer, handle, requireSameOrigin } from '@/server/account'
import { linkPurpose, requestLink } from '@/server/account-links'
import { auth, CLIENT_ADDRESS_HEADER, requestFacts } from '@/server/auth'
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
    const endpoint = (await params).all.join('/')
    if (!OPEN.has(endpoint)) return answer({ message: 'Not found' }, { status: 404 })
    const body = await readText(request, MAX_BODY_BYTES)
    const headers = new Headers(request.headers)
    headers.set(CLIENT_ADDRESS_HEADER, clientAddress(request))
    // The body is written anew for some, so its stated length may be wrong.
    headers.delete('content-length')
    // The endpoint as we read it, not as it was written: Better Auth counts tries by the path's exact letters.
    const url = new URL(`/api/auth/${endpoint}`, request.url)
    const ask = (text: string) => auth().handler(new Request(url, { method: 'POST', headers, body: text || null }))

    const purpose = linkPurpose(endpoint)
    const work = () => requestFacts.run({}, () => (purpose ? requestLink(purpose, request, body, (fields) => ask(JSON.stringify(fields))) : ask(body)))
    const response = await (EVEN.has(endpoint) ? inEvenTime(work) : work())
    response.headers.set('Cache-Control', 'no-store')
    return response
  })
}
