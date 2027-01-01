/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { all, is } from '@/planner';
import { dayRule, defaultRules, pairingRule as buildPairing } from '@/rules';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { RuleList } from './RuleList';
import { TEST_RULE_PARTS } from '@/rules/test-parts';
const pairingRule = (owner: { id: number; name: string }, categories: number[]) => buildPairing(owner, categories, TEST_RULE_PARTS.list);

const scrollIntoView = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const stored = (r: object) => ({ enabled: true, created_at: '', ...r }) as never;

beforeEach(async () => {
  await Promise.all([db.rules.clear(), db.components.clear(), db.categories.clear(), db.notices.clear()]);
  const { parts } = await ensurePartsAndTagGroups();
  const defaults = defaultRules(parts);
  await db.rules.bulkAdd([
    stored({ name: 'No paneer on weekdays', spec: { template: 'exclude', params: { match: is('protein_tag', 'paneer'), strength: 'must' } } }),
    stored({ name: 'Fish Fridays', spec: { template: 'exclude', params: { match: is('protein_tag', 'fish'), strength: 'must' } } }),
    stored(defaults.find((r) => r.default_key === 'variety')!),
    stored(defaults.find((r) => r.default_key === 'prefer-frequent')!),
    stored(pairingRule({ id: 1, name: 'Sambar' }, [1])),
    stored(dayRule({ id: 2, name: 'Pulao' }, ['saturday', 'sunday'])),
  ]);
});

const detailsOf = (summary: string) => screen.getByText(summary).closest('details')!;

describe('RuleList', () => {
  it('lists the user\'s rules, with planner defaults tucked into a collapsed section, and no dish settings', async () => {
    render(<RuleList />);

    expect(await screen.findByRole('heading', { name: 'Your rules' })).toBeInTheDocument();
    expect(screen.getByText('No paneer on weekdays')).toBeInTheDocument();
    expect(detailsOf('Planner defaults (2)')).not.toHaveAttribute('open');
    expect(within(detailsOf('Planner defaults (2)')).getByText('Vary dishes across the week')).toBeInTheDocument();
    expect(screen.queryByText(/Dish settings/)).not.toBeInTheDocument();
    expect(screen.queryByText('Pulao: only on certain days')).not.toBeInTheDocument();
    expect(screen.getByText('4 rules · 4 active')).toBeInTheDocument();
  });

  it('labels each rule with what it gives way to', async () => {
    await db.rules.add(stored({ name: 'Lean on dal', spec: { template: 'prefer', params: { match: is('protein_tag', 'dal'), direction: 'prefer', weight: 2 } } }));
    render(<RuleList />);
    const row = (await screen.findByText('Lean on dal')).closest('[id^="rule-"]') as HTMLElement;

    const badge = within(row).getByText('Frequency');
    await userEvent.hover(badge);
    expect((await screen.findAllByText('Gives way to any link')).length).toBeGreaterThan(0);
    expect(within(screen.getByText('No paneer on weekdays').closest('[id^="rule-"]') as HTMLElement).getByText('Your rule')).toBeInTheDocument();
  });

  it('filters every section by name or description and opens the sections that have matches', async () => {
    render(<RuleList />);
    await screen.findByRole('heading', { name: 'Your rules' });

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search rules' }), 'vary dishes');

    expect(screen.queryByRole('heading', { name: 'Your rules' })).not.toBeInTheDocument();
    expect(detailsOf('Planner defaults (1)')).toHaveAttribute('open');
    expect(screen.getByText('Vary dishes across the week')).toBeInTheDocument();

    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search rules' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search rules' }), 'never include dishes with paneer');
    expect(screen.getByText('No paneer on weekdays')).toBeInTheDocument();
    expect(screen.queryByText('Fish Fridays')).not.toBeInTheDocument();
  });

  it('says so when nothing matches, instead of showing empty sections', async () => {
    render(<RuleList />);
    await screen.findByRole('heading', { name: 'Your rules' });

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search rules' }), 'zzz');

    expect(screen.getByText('No rules match “zzz”')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your rules' })).not.toBeInTheDocument();
  });

  it('restores the missing planner defaults and reports how many came back', async () => {
    render(<RuleList />);
    await screen.findByRole('heading', { name: 'Your rules' });

    await userEvent.click(within(detailsOf('Planner defaults (2)')).getByRole('button', { name: 'Restore defaults' }));

    expect(await screen.findByText('Restored 8 default rules')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Planner defaults (8)')).toBeInTheDocument());

    await userEvent.click(within(detailsOf('Planner defaults (8)')).getByRole('button', { name: 'Restore defaults' }));
    expect(await screen.findByText('All default rules are already there')).toBeInTheDocument();
    expect(await db.rules.count()).toBe(2 + 8 + 2 + 2);
  });

  it('still offers the defaults when every one has been deleted', async () => {
    await db.rules.filter((r) => !!r.default_key).delete();
    render(<RuleList />);

    expect(await screen.findByText('Planner defaults (0)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
    expect(await screen.findByText('Restored 10 default rules')).toBeInTheDocument();
  });

  it('reads rules over parts by part and category name, and flags one naming a deleted category', async () => {
    const { parts } = await ensurePartsAndTagGroups();
    const curry = parts.find((p) => p.legacy === 'curry')!.id;
    const gravy = (await db.categories.add({ name: 'gravy', part_id: curry, created_at: '' })) as number;
    await db.rules.bulkAdd([
      stored({ name: 'Gravy at lunch', spec: { template: 'limit', params: { match: all(is('part', curry), is('category', gravy)), per: 'meal', max: 1, strength: 'must' } } }),
      stored({ name: 'Gone category', spec: { template: 'exclude', params: { match: is('category', 9999), strength: 'must' } } }),
    ]);
    render(<RuleList />);

    expect(await screen.findByText('Gravy curries: at most 1 per meal')).toBeInTheDocument();
    const gone = screen.getByText('Gone category').closest('[id^="rule-"]') as HTMLElement;
    await userEvent.hover(within(gone).getByText('Not applied'));
    expect((await screen.findAllByText('Refers to category #9999, which no longer exists')).length).toBeGreaterThan(0);
  });

  it('describes a rule left on a field dishes no longer have, and flags it as not applied', async () => {
    render(<RuleList />);

    // "Fish Fridays" still matches on protein_tag, which v27 could not rewrite and dishes lost in v28.
    const fish = (await screen.findByText('Fish Fridays')).closest('[id^="rule-"]') as HTMLElement;
    expect(within(fish).getByText('Never include dishes with fish')).toBeInTheDocument();
    await userEvent.hover(within(fish).getByText('Not applied'));
    expect((await screen.findAllByText(/old "Protein" field, which dishes no longer have, so it is not planned/)).length).toBeGreaterThan(0);
  });

  it('opens the planner defaults for a default rule, and does nothing for a rule that is gone', async () => {
    const variety = (await db.rules.toArray()).find((r) => r.default_key === 'variety')!;
    window.location.hash = `#rule-${variety.id}`;
    const { unmount } = render(<RuleList />);
    await waitFor(() => expect(detailsOf('Planner defaults (2)')).toHaveAttribute('open'));
    unmount();

    window.location.hash = '#rule-99999';
    render(<RuleList />);
    await screen.findByRole('heading', { name: 'Your rules' });
    expect(detailsOf('Planner defaults (2)')).not.toHaveAttribute('open');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('scrolls to a linked rule, highlights it and opens its editor', async () => {
    const fish = (await db.rules.toArray()).find((r) => r.name === 'Fish Fridays')!;
    window.location.hash = `#rule-${fish.id}`;
    const { container } = render(<RuleList />);

    expect(await screen.findByRole('heading', { name: 'Edit rule' })).toBeInTheDocument();
    expect(container.querySelector(`#rule-${fish.id}`)).toHaveAttribute('data-highlighted', 'true');
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('sends a link to a dish setting to the dish that owns it', async () => {
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {});
    const pairing = (await db.rules.toArray()).find((r) => r.owner_component_id === 1)!;
    window.location.hash = `#rule-${pairing.id}`;
    render(<RuleList />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/library#dish-1'));
    replace.mockRestore();
  });
});

describe('RuleList: cleanup notice', () => {
  it('shows what deletes did to rules, and nothing once dismissed', async () => {
    await db.notices.put({ id: 'rule-cleanup', kind: 'rule-cleanup', converted: 0, dropped: [], created_at: '', dismissed: false, changed: [{ id: 9, name: 'Fish Fridays', reason: 'rewritten' }] });
    render(<RuleList />);
    expect(await screen.findByText('1 rule changed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss rule cleanup notice' }));
    await waitFor(() => expect(screen.queryByText('1 rule changed')).toBeNull());
  });
});
