/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TagGroupRecord } from '@/types/tags';
import { TagFilter } from './TagFilter';

afterEach(cleanup);

// Diet (veg 1, vegan 2) and Region (south 1); both groups name a value "Any" to show chips are told apart by group.
const GROUPS: TagGroupRecord[] = [
  { id: 7, name: 'Diet', position: 0, multiple: true, values: [{ id: 1, name: 'Veg' }, { id: 2, name: 'Vegan' }, { id: 3, name: 'Any' }], created_at: '' },
  { id: 8, name: 'Region', position: 1, multiple: true, values: [{ id: 1, name: 'South' }, { id: 2, name: 'Any' }], created_at: '' },
];

const setup = (props: Partial<React.ComponentProps<typeof TagFilter>> = {}) => {
  const onToggle = vi.fn();
  render(<TagFilter groups={GROUPS} active={{ 7: [1], 8: [1] }} onToggle={onToggle} {...props} />);
  return { onToggle };
};

describe('TagFilter', () => {
  it('renders every value of every tag group as a button, pressed only when active', () => {
    setup();
    expect(screen.getAllByRole('button')).toHaveLength(5);
    const diet = within(screen.getByRole('group', { name: 'Diet' }));
    expect(diet.getByRole('button', { name: 'Veg' })).toHaveAttribute('aria-pressed', 'true');
    expect(diet.getByRole('button', { name: 'Vegan' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(screen.getByRole('group', { name: 'Region' })).getByRole('button', { name: 'South' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders nothing before there are tag groups', () => {
    setup({ groups: [] });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('toggles from the keyboard, naming the group and the value', async () => {
    const { onToggle } = setup();
    screen.getByRole('button', { name: 'Vegan' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onToggle).toHaveBeenCalledWith(7, 2);
    within(screen.getByRole('group', { name: 'Region' })).getByRole('button', { name: 'Any' }).focus();
    await userEvent.keyboard(' ');
    expect(onToggle).toHaveBeenLastCalledWith(8, 2);
  });

  it('disables values that would match nothing, unless they are already active', async () => {
    const { onToggle } = setup({ isDisabled: (group, value) => group === 7 && (value === 2 || value === 1) });
    expect(screen.getByRole('button', { name: 'Vegan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Veg' })).not.toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Vegan' }));
    expect(onToggle).not.toHaveBeenCalled();
  });
});
