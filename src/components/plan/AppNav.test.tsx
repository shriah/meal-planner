/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAssistantOn } from '@/assistant/setting';
import { AppNav } from './AppNav';

const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

afterEach(cleanup);

describe('AppNav', () => {
  it('opens the assistant in a side sheet from "Ask assistant"', async () => {
    localStorage.clear();
    setAssistantOn(true);
    render(<AppNav />);

    await userEvent.click(screen.getByRole('button', { name: 'Ask assistant' }));

    const sheet = await screen.findByRole('dialog', { name: 'Rules assistant' });
    expect(within(sheet).getByLabelText('Gemini API key')).toBeInTheDocument();
    expect(within(sheet).getByText(/kept in this browser in plain text/)).toBeInTheDocument();
  });

  it.each([
    ['/', []],
    ['/rules', ['Rules']],
    ['/rules/new', ['Rules']],
    ['/library', ['Meal Library']],
  ])('on %s marks %j as the current page', (pathname, current) => {
    nav.pathname = pathname;
    render(<AppNav />);
    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(current);
  });
});
