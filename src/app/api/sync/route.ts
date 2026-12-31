import { answer, handle, requireAccount } from '@/server/account'
import { copyOf } from '@/server/planner-snapshot'
import { createRateLimit } from '@/server/request-guard'
import type { AccountCopy } from '@/services/sync-protocol'

const checkRate = createRateLimit({ perClient: 60, perInstance: 1200 })

/** Who is signed in and which copy the account holds. */
export function GET(request: Request) {
  return handle('Sync', async () => {
    await checkRate(request)
    const { accountId, email, cookies } = await requireAccount(request)
    return answer({ accountId, email, ...await copyOf(accountId) } satisfies AccountCopy, { cookies })
  })
}
