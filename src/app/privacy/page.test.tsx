/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import PrivacyPage from './page'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

it('names who runs the app, and leaves no placeholder', () => {
  const { container } = render(<PrivacyPage />)
  expect(container.querySelector('mark')).toBeNull()
  expect(screen.getByRole('heading', { name: 'If you make an account' })).toBeInTheDocument()
  expect(container).toHaveTextContent('There are two cookies')
})

it('says nothing of accounts when they are switched off', () => {
  vi.stubEnv('NEXT_PUBLIC_ACCOUNTS', 'off')
  const { container } = render(<PrivacyPage />)
  expect(container).not.toHaveTextContent(/account|sign in|share link|Resend|Neon/i)
  expect(container).toHaveTextContent('There are no cookies.')
  expect(container).toHaveTextContent('We do not have a copy.')
})
