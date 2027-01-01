import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { throughResend, type Email } from './email'

// A stand-in for Resend on this machine: it keeps what it was sent and answers what the test says.
let received: { method?: string; path?: string; headers: IncomingHttpHeaders; body: unknown }[] = []
let answers: { status: number; body: object | string }[] = []
const server = createServer((request, response) => {
  let text = ''
  request.on('data', (chunk) => { text += String(chunk) })
  request.on('end', () => {
    received.push({ method: request.method, path: request.url, headers: request.headers, body: JSON.parse(text) })
    const { status, body } = answers.shift() ?? { status: 200, body: { id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' } }
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body))
  })
})
beforeAll(() => new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) }))
afterAll(() => new Promise((done) => { server.close(done) }))
beforeEach(() => { received = []; answers = [] })

const email: Email = { to: 'asha@example.com', subject: 'Hello', text: 'A text', html: '<p>A text</p>', key: 'key-1' }
const send = (path = '/emails') => {
  const { port } = server.address() as AddressInfo
  return throughResend({ apiKey: 're_secret', from: 'Food Planner <hello@example.com>' }, { url: `http://127.0.0.1:${port}${path}`, retryAfterMs: 1 })(email)
}
const refusal = (status: number, name: string) => ({ status, body: { statusCode: status, name, message: 'About asha@example.com' } })

it('sends one request in the shape Resend documents', async () => {
  await send()
  expect(received).toHaveLength(1)
  expect(received[0]).toMatchObject({
    method: 'POST', path: '/emails',
    headers: { authorization: 'Bearer re_secret', 'content-type': 'application/json', 'idempotency-key': 'key-1', 'user-agent': 'food-planner/1.0' },
    body: { from: 'Food Planner <hello@example.com>', to: ['asha@example.com'], subject: 'Hello', text: 'A text', html: '<p>A text</p>' },
  })
})

it('tries once more with the same key when that can help', async () => {
  answers = [refusal(429, 'rate_limit_exceeded')]
  await send()
  answers = [{ status: 502, body: {} }]
  await send()
  answers = [{ status: 502, body: '<html>Bad gateway</html>' }]
  await send()
  expect(received.map((r) => r.headers['idempotency-key'])).toEqual(Array(6).fill('key-1'))
})

it.each([
  [429, 'daily_quota_exceeded'],
  [429, 'monthly_quota_exceeded'],
  [403, 'validation_error'],
])('gives up at once on %s %s, saying why without the address', async (status, name) => {
  answers = [refusal(status, name)]
  const failure: unknown = await send().catch((e: unknown) => e)
  expect(failure).toMatchObject({ code: name.toUpperCase() })
  expect(String(failure)).not.toContain('asha')
  expect(received).toHaveLength(1)
})

it.each([
  ['error code: 1010', 'HTTP_403_NOT_FROM_RESEND_1010'],
  ['<html>No entry for asha@example.com</html>', 'HTTP_403_NOT_FROM_RESEND'],
  [{ message: 'About asha@example.com' }, 'HTTP_403'],
])('tells a refusal that is not one of Resend’s own apart: %j', async (body, code) => {
  answers = [{ status: 403, body }]
  await expect(send()).rejects.toMatchObject({ code })
  expect(received).toHaveLength(1)
})

it('gives up when nobody answers', async () => {
  const lost = throughResend({ apiKey: 'x', from: 'a@example.com' }, { url: 'http://127.0.0.1:1/', retryAfterMs: 1 })
  await expect(lost(email)).rejects.toMatchObject({ code: 'NO_ANSWER' })
})
