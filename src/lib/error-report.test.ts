/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildErrorReport, errorReportSchema } from './error-report';

const STACK = `TypeError: Cannot read "Rajma Chawal" of undefined
    at render (https://plan.example/_next/static/chunks/0abc~x.js:1:234)
    at https://plan.example/_next/static/chunks/main.js:9:1
    at other (https://plan.example/share/secret-token:3:4)`;
const failure = (over: object = {}) => Object.assign(new TypeError('Cannot read "Rajma Chawal" of undefined'), { stack: STACK, ...over });

describe('buildErrorReport', () => {
  it('has the kind of error and positions in our scripts, never the message or an address', () => {
    const report = buildErrorReport('page', failure({ digest: '123@E1' }));
    expect(report).toEqual({ source: 'page', name: 'TypeError', digest: '123@E1', frames: ['chunks/0abc~x.js:1:234', 'chunks/main.js:9:1'] });
    expect(JSON.stringify(report)).not.toMatch(/Rajma|plan\.example|secret/);
  });

  it('passes its own schema whatever was thrown', () => {
    const odd = [undefined, null, 'Rajma Chawal', { name: 'x' }, failure({ name: 'My dal rule', digest: 'a b' }), failure({ stack: undefined }),
      failure({ stack: STACK.repeat(50) }), failure({ stack: `at https://a/_next/static/${'x'.repeat(500)}.js:1:1` })];
    for (const thrown of odd) {
      const report = buildErrorReport('window', thrown);
      expect(errorReportSchema.safeParse(report).success).toBe(true);
      expect(JSON.stringify(report)).not.toMatch(/Rajma|dal/);
    }
  });
});

describe('reportError', () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  beforeEach(() => { vi.resetModules(); fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock); });
  afterEach(() => vi.unstubAllGlobals());
  const at = (line: number) => failure({ stack: `at https://a/_next/static/chunks/a.js:${line}:1` });

  it('sends an error once, and at most five in a page load', async () => {
    const { reportError } = await import('./report-error');
    reportError('page', at(1));
    reportError('page', at(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (let i = 2; i < 20; i++) reportError('page', at(i));
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('leaves out page-wide errors that never touched our scripts, such as an extension\'s', async () => {
    const { reportError } = await import('./report-error');
    reportError('window', failure({ stack: 'at chrome-extension://abc/x.js:1:1' }));
    reportError('promise', 'nope');
    expect(fetchMock).not.toHaveBeenCalled();
    reportError('database', failure({ stack: undefined }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
