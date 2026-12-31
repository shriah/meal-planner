// What every public POST route checks before it does any work: how often, how big, and what shape.
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible'
import type { z } from 'zod'

/** A request turned away, with a message fit to show the person. */
export class RequestRefused extends Error {
  readonly status: number
  readonly retryAfterSeconds?: number
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message)
    this.name = 'RequestRefused'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export function refusalResponse(refused: RequestRefused): Response {
  return Response.json({ error: refused.message }, {
    status: refused.status,
    headers: refused.retryAfterSeconds === undefined ? {} : { 'Retry-After': String(refused.retryAfterSeconds) },
  })
}

/**
 * The address the nearest proxy saw: the last one in `x-forwarded-for`, since a caller can write the ones before it.
 * Next's own server fills the header in when no proxy did, but then a caller can also send its own.
 */
export function clientAddress(request: { headers: Headers }): string {
  return request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown'
}

/**
 * Limits calls per client and in total, per minute. Counts live in this process's memory: a restart forgets them and
 * each server instance counts on its own, so N instances allow up to N times as much. It stops accidents and simple
 * abuse; a determined, distributed caller has to be stopped by the host. The total is the backstop when addresses cannot
 * be trusted.
 */
export function createRateLimit({ perClient, perInstance }: { perClient: number; perInstance: number }) {
  const clients = new RateLimiterMemory({ points: perClient, duration: 60 })
  const instance = new RateLimiterMemory({ points: perInstance, duration: 60 })
  return async (request: { headers: Headers }): Promise<void> => {
    try {
      // The client first: one that is over its own limit must not use up everybody's.
      await clients.consume(clientAddress(request))
      await instance.consume('all')
    } catch (e) {
      if (!(e instanceof RateLimiterRes)) throw e
      throw new RequestRefused(429, 'Too many requests. Wait a minute and try again.', Math.ceil(e.msBeforeNext / 1000))
    }
  }
}

export async function readText(request: Request, maxBytes: number): Promise<string> {
  const tooBig = () => new RequestRefused(413, 'That request is too big.')
  // The stated length only saves reading; it can be missing or wrong, so the bytes are counted as they arrive.
  if (Number(request.headers.get('content-length')) > maxBytes) throw tooBig()
  const reader = request.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw tooBig()
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** The request's JSON body, checked against a schema. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T, maxBytes: number): Promise<z.output<T>> {
  // Asking for JSON also keeps other sites' forms out: a browser will not send this type across sites without asking first.
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestRefused(415, 'Send the request as JSON.')
  }
  const text = await readText(request, maxBytes)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new RequestRefused(400, 'That request is not valid JSON.')
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new RequestRefused(400, 'That request is missing something or has a value that is not allowed.')
  return parsed.data
}
