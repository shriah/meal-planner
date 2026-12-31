import { answer, handle, requireAccount, requireSameOrigin } from '@/server/account'
import { createRateLimit, readJson } from '@/server/request-guard'
import { makeLink, removeLink, tokenOf } from '@/server/share-link'
import { makeLinkSchema, type ShareLink } from '@/services/share-link-protocol'

const checkRate = createRateLimit({ perClient: 30, perInstance: 600 })
const reply = (token: string | null, cookies: string[]) => answer({ token } satisfies ShareLink, { cookies })

export function GET(request: Request) {
  return handle('Reading the share link', async () => {
    await checkRate(request)
    const { accountId, cookies } = await requireAccount(request)
    return reply(await tokenOf(accountId), cookies)
  })
}

export function POST(request: Request) {
  return handle('Making the share link', async () => {
    requireSameOrigin(request)
    await checkRate(request)
    const { accountId, cookies } = await requireAccount(request)
    return reply(await makeLink(accountId, await readJson(request, makeLinkSchema, 1_000)), cookies)
  })
}

export function DELETE(request: Request) {
  return handle('Removing the share link', async () => {
    requireSameOrigin(request)
    await checkRate(request)
    const { accountId, cookies } = await requireAccount(request)
    await removeLink(accountId)
    return reply(null, cookies)
  })
}
