import { z } from 'zod'

// What the browser and the server say to each other about the share link.

/** The answer of every `/api/share-link` method: the link as it is now. No token: sharing is off. */
export const shareLinkSchema = z.object({ token: z.string().nullable() })
export type ShareLink = z.infer<typeof shareLinkSchema>

/** `POST /api/share-link` */
export const makeLinkSchema = z.strictObject({
  /** The link to replace, which stops working. Null to make the first one. */
  replaces: z.string().max(100).nullable(),
  /** Decides which week is "this week" for whoever opens the link. */
  timeZone: z.string().max(100).refine((timeZone) => {
    try {
      return !!new Intl.DateTimeFormat('en', { timeZone })
    } catch {
      return false
    }
  }),
})
export type MakeLink = z.infer<typeof makeLinkSchema>

export const sharePath = (token: string) => `/share/${token}`
