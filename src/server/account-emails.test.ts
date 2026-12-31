import { expect, it } from 'vitest'
import { linkFragment, readLinkFragment } from '@/services/account-rules'
import { writeAccountEmail } from './account-emails'

it('escapes the link in the HTML, and gives it as it is in the text', () => {
  const to = `https://planner.example.com/x?a=1&b="'><script>`
  const { html, text } = writeAccountEmail('reset', to)
  expect(html).toContain('href="https://planner.example.com/x?a=1&amp;b=&quot;&#39;&gt;&lt;script&gt;"')
  expect(html).not.toContain('<script>')
  expect(text).toContain(to)
})

it('has no images, and no address but the link', () => {
  for (const kind of ['confirm', 'exists', 'reset'] as const) {
    const { html } = writeAccountEmail(kind, 'https://planner.example.com/set-password#token=x')
    expect(html).not.toMatch(/<img|src=|url\(/)
    expect(html.match(/https?:/g)).toHaveLength(1)
  }
})

it('reads back any email address from the link', () => {
  const link = { token: 'abc', email: `o'hara+food&x=1#y@example.com`, isNew: true }
  expect(readLinkFragment(linkFragment(link))).toEqual(link)
  expect(readLinkFragment('#token=abc')).toBeNull()
  expect(readLinkFragment('')).toBeNull()
})
