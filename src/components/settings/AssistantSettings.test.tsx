/** @vitest-environment happy-dom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getApiKey, setApiKey } from '@/assistant/key-store';
import { isAssistantOn, setAssistantOn } from '@/assistant/setting';
import { AppNav } from '@/components/plan/AppNav';
import { AssistantSettings } from './AssistantSettings';

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const button = () => screen.queryByRole('button', { name: 'Ask assistant' });
const box = () => screen.getByRole('checkbox', { name: 'Use the rules assistant' });
const showBoth = () => render(<><AppNav /><AssistantSettings /></>);

describe('the assistant setting', () => {
  it('is off by default, and looking at it stores nothing', () => {
    showBoth();
    expect(box()).not.toBeChecked();
    expect(button()).not.toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it('puts "Ask assistant" in the nav as soon as it is switched on, and takes it out again', async () => {
    showBoth();
    await userEvent.click(box());
    expect(button()).toBeInTheDocument();
    await userEvent.click(box());
    expect(button()).not.toBeInTheDocument();
  });

  it('is on for someone who already has a key, until they switch it off; the key stays', async () => {
    setApiKey('abc');
    showBoth();
    expect(button()).toBeInTheDocument();
    await userEvent.click(box());
    expect(button()).not.toBeInTheDocument();
    expect(getApiKey()).toBe('abc');
  });

  it('removes only the key', async () => {
    setApiKey('abc');
    showBoth();
    await userEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(getApiKey()).toBeNull();
    expect(isAssistantOn()).toBe(true);
    expect(screen.queryByRole('button', { name: 'Remove key' })).not.toBeInTheDocument();
  });

  it('is off when storage is blocked', () => {
    const blocked = () => { throw new DOMException('blocked', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    setAssistantOn(true);
    expect(isAssistantOn()).toBe(false);
  });
});
