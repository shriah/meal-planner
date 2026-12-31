import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_DAYS } from '@/types/plan';
import { EXPORT_LIMITS, mealText } from '@/services/export-schema';

const LONG_DISH = 'Hyderabadi-style Slow-cooked Dum Vegetable Biryani with Caramelised Onions';
const week = (text: string) => ({
  weekLabel: 'Week of Dec 28 – Jan 3, 2027',
  slots: ALL_DAYS.flatMap((day) => (['breakfast', 'lunch', 'dinner'] as const).map((meal_slot) => ({ day, meal_slot, text }))),
});

/** A fresh copy of the route, so each test starts with nothing counted. */
async function freshPost() {
  vi.resetModules();
  return (await import('./route')).POST;
}
const send = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('http://app.test/api/export-plan', { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });
const pngSize = async (res: Response) => {
  const view = new DataView(await res.arrayBuffer());
  return { width: view.getUint32(16), height: view.getUint32(20) };
};

afterEach(() => vi.restoreAllMocks());

describe('POST /api/export-plan', () => {
  it('draws a week, taller when the dish names are long', async () => {
    const POST = await freshPost();
    const short = await POST(send(JSON.stringify(week('Idli, Sambar'))));
    expect(short.status).toBe(200);
    expect(short.headers.get('content-type')).toBe('image/png');
    expect(short.headers.get('content-disposition')).toBe('attachment; filename="meal-plan-week-of-dec-28-jan-3-2027.png"');
    const long = await POST(send(JSON.stringify(week(Array(6).fill(LONG_DISH).join(', ')))));
    expect(long.status).toBe(200);
    const [a, b] = [await pngSize(short), await pngSize(long)];
    expect(a.width).toBe(390);
    expect(b.height).toBeGreaterThan(a.height * 2);
  });

  it('draws the longest week the client can send, in a three-byte script', async () => {
    const POST = await freshPost();
    const res = await POST(send(JSON.stringify(week(mealText(Array(200).fill('पनीर मसाला'))))));
    expect(res.status).toBe(200);
  }, 30_000);

  // A script without a font is drawn as one empty box a letter, so two words of three plain letters would look the same.
  it.each([
    ['Devanagari', 'कमल', 'गरम'],
    ['Bengali', 'কমল', 'গরম'],
    ['Gujarati', 'કમલ', 'ગરમ'],
    ['Gurmukhi', 'ਕਮਲ', 'ਗਰਮ'],
    ['Odia', 'କମଳ', 'ଗରମ'],
    ['Tamil', 'கமல', 'சரம'],
    ['Telugu', 'కమల', 'గరమ'],
    ['Kannada', 'ಕಮಲ', 'ಗರಮ'],
    ['Malayalam', 'കമല', 'ഗരമ'],
  ])('draws the letters of a dish named in %s', async (_, one, other) => {
    const POST = await freshPost();
    const image = async (text: string) => {
      const res = await POST(send(JSON.stringify(week(`Idli, ${text}`))));
      expect(res.status).toBe(200);
      return Buffer.from(await res.arrayBuffer());
    };
    expect((await image(one)).equals(await image(other))).toBe(false);
  });

  it.each([
    ['not JSON', '{'],
    ['no meals', JSON.stringify({ ...week('x'), slots: [] })],
    ['too many meals', JSON.stringify({ ...week('x'), slots: Array(EXPORT_LIMITS.meals + 1).fill(week('x').slots[0]) })],
    ['an unknown day', JSON.stringify({ ...week('x'), slots: [{ ...week('x').slots[0], day: 'someday' }] })],
    ['a meal that is too long', JSON.stringify(week('x'.repeat(EXPORT_LIMITS.mealChars + 1)))],
    ['a week label that is too long', JSON.stringify({ ...week('x'), weekLabel: 'x'.repeat(101) })],
    ['the wrong shape', 'null'],
  ])('refuses %s with a plain message', async (_, body) => {
    const POST = await freshPost();
    const res = await POST(send(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/^That request /);
  });

  it('refuses a body that is not sent as JSON, which another site could post from a form', async () => {
    const POST = await freshPost();
    expect((await POST(send(JSON.stringify(week('x')), { 'Content-Type': 'text/plain' }))).status).toBe(415);
  });

  it('refuses a big body whether or not its length is stated', async () => {
    const POST = await freshPost();
    const big = 'x'.repeat(EXPORT_LIMITS.bodyBytes + 1);
    expect((await POST(send(big, { 'content-length': String(big.length) }))).status).toBe(413);
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(10_000)); } });
    const res = await POST(new Request('http://app.test/', { method: 'POST', body: endless, headers: { 'Content-Type': 'application/json' }, duplex: 'half' } as RequestInit));
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(20);
  });

  it('limits one client without limiting another, by the address the nearest proxy wrote', async () => {
    const POST = await freshPost();
    const from = (address: string) => POST(send('{', { 'x-forwarded-for': address }));
    for (let i = 0; i < 10; i++) expect((await from(`10.0.0.${i}, 1.1.1.1`)).status).toBe(400);
    const refused = await from('10.9.9.9, 1.1.1.1');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await refused.json()).error).toBe('Too many requests. Wait a minute and try again.');
    expect((await from('2.2.2.2')).status).toBe(400);
  });

  it('limits everybody together too, for callers that invent addresses', async () => {
    const POST = await freshPost();
    const statuses = [];
    for (let i = 0; i < 61; i++) statuses.push((await POST(send('{', { 'x-forwarded-for': `3.3.3.${i}` }))).status);
    expect(statuses.slice(0, 60).every((s) => s === 400)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});

describe('mealText', () => {
  it('joins names, marks an empty meal, and cuts a very long one within the limit', () => {
    expect(mealText(['Idli', 'Sambar'])).toBe('Idli, Sambar');
    expect(mealText([])).toBe('—');
    const cut = mealText(['🍛'.repeat(EXPORT_LIMITS.mealChars)]);
    expect(cut.length).toBeLessThanOrEqual(EXPORT_LIMITS.mealChars);
    expect(cut).toMatch(/🍛…$/u);
  });
});
