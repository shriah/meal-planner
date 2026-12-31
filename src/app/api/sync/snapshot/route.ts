import { answer, handle, requireAccount, requireSameOrigin } from '@/server/account'
import { hasUsableRows, saveCopy, snapshotOf } from '@/server/planner-snapshot'
import { createRateLimit, readJson, RequestRefused } from '@/server/request-guard'
import { MAX_SYNC_BYTES, saveRequestSchema, type AccountCopy, type AccountSnapshot } from '@/services/sync-protocol'

const checkReadRate = createRateLimit({ perClient: 30, perInstance: 300 })
const checkSaveRate = createRateLimit({ perClient: 30, perInstance: 300 })

export function GET(request: Request) {
  return handle('Reading a planner', async () => {
    await checkReadRate(request)
    const { accountId, cookies } = await requireAccount(request)
    return answer({ accountId, ...await snapshotOf(accountId) } satisfies AccountSnapshot, { cookies })
  })
}

export function PUT(request: Request) {
  return handle('Saving a planner', async () => {
    requireSameOrigin(request)
    await checkSaveRate(request)
    // Before the body, so only someone with an account can make the server read a large one.
    const { accountId, email, cookies } = await requireAccount(request)
    const save = await readJson(request, saveRequestSchema, MAX_SYNC_BYTES)
    if (save.accountId !== accountId) throw new RequestRefused(403, 'Another account is signed in now.')
    if (!hasUsableRows(save.snapshot)) throw new RequestRefused(400, 'This planner has something in it that cannot be read back.')
    const { kept, copy } = await saveCopy(accountId, save)
    return answer({ accountId, email, ...copy } satisfies AccountCopy, { status: kept ? 200 : 409, cookies })
  })
}
