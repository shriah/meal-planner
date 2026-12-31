import { afterEach, describe, expect, it, vi } from 'vitest';

async function freshPost() {
  vi.resetModules();
  return (await import('./route')).POST;
}
const send = (body: unknown) =>
  new Request('http://app.test/api/client-errors', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const REPORT = { source: 'page', name: 'TypeError', frames: ['chunks/a.js:1:2'] };

afterEach(() => vi.restoreAllMocks());

describe('POST /api/client-errors', () => {
  it('writes the report to the server log on one line and answers with nothing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await (await freshPost())(send(REPORT));
    expect(res.status).toBe(204);
    expect(log.mock.calls).toEqual([['Client error:', JSON.stringify(REPORT)]]);
  });

  it.each([
    ['anything beyond the report', { ...REPORT, message: 'Rajma Chawal' }],
    ['a name that is not a kind of error', { ...REPORT, name: 'Rajma\nChawal' }],
    ['frames that are not places in our code', { ...REPORT, frames: ['https://plan.example/share/token'] }],
    ['too many frames', { ...REPORT, frames: Array(11).fill(REPORT.frames[0]) }],
  ])('refuses %s and logs nothing', async (_, body) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await (await freshPost())(send(body))).status).toBe(400);
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses a big body, and a client that calls too often', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const POST = await freshPost();
    expect((await POST(send({ ...REPORT, name: 'x'.repeat(5000) }))).status).toBe(413);
    for (let i = 0; i < 19; i++) expect((await POST(send(REPORT))).status).toBe(204);
    expect((await POST(send(REPORT))).status).toBe(429);
  });
});
