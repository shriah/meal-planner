/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { all, any, is } from '@/planner';
import { addComponent } from '@/services/food-db';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { capRules, type RuleSpecInput } from '@/rules';
import type { RuleRecord } from '@/db/client';
import { RuleEditor } from './RuleEditor';

afterEach(() => cleanup());

beforeEach(async () => {
  await Promise.all([db.categories.clear(), db.components.clear(), db.rules.clear(), db.parts.clear(), db.tag_groups.clear()]);
  const { parts, tagGroups } = await ensurePartsAndTagGroups();
  const curry = parts.find((p) => p.legacy === 'curry')!.id;
  // The converted groups' values by name, as `{ group id: [value ids] }`.
  const tags = (named: Record<'dietary' | 'protein' | 'regional', string>) => Object.fromEntries(Object.entries(named).map(([key, name]) => {
    const group = tagGroups.find((g) => g.legacy === key)!;
    return [group.id, [group.values.find((v) => v.name === name)!.id]];
  }));
  await addComponent({ name: 'Fish Curry', part_id: curry, tags: tags({ dietary: 'non-veg', protein: 'fish', regional: 'coastal-konkan' }), created_at: '' });
  await addComponent({ name: 'Dal Tadka', part_id: curry, tags: tags({ dietary: 'veg', protein: 'dal', regional: 'north-indian' }), created_at: '' });
});

/** Renders the editor and waits for it to show, once the parts have loaded. */
async function renderLoaded(ui: React.ReactElement) {
  render(ui);
  await screen.findByRole('button', { name: /^(Add rule|Save changes)$/ });
}

/** The converted protein group's "fish" tag, as the editor stores it. */
async function fishTag(): Promise<string> {
  const group = (await db.tag_groups.toArray()).find((g) => g.legacy === 'protein')!;
  return `${group.id}:${group.values.find((v) => v.name === 'fish')!.id}`;
}

async function choose(trigger: HTMLElement, option: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('RuleEditor', () => {
  it('creates a rule from conditions and shows its description and matches', async () => {
    const onSaved = vi.fn();
    await renderLoaded(<><RuleEditor onSaved={onSaved} /><Toaster /></>);

    await userEvent.type(screen.getByLabelText(/Rule name/), 'No fish on Fridays');
    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }));
    await choose(screen.getByRole('combobox', { name: 'Condition 1 field' }), 'Tag');
    await choose(screen.getByRole('combobox', { name: 'Condition 1 tag group' }), 'Protein');
    await choose(await screen.findByRole('combobox', { name: 'Add protein' }), 'fish');
    await userEvent.click(within(screen.getByRole('group', { name: 'Days' })).getByRole('button', { name: 'Fri' }));

    expect(screen.getByText('Matches 1 dish: Fish Curry')).toBeInTheDocument();
    expect(screen.getByText('Never include dishes whose Protein is fish on Friday')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(await screen.findByText('Rule “No fish on Fridays” added')).toBeInTheDocument();
    const [rule] = await db.rules.toArray();
    expect(rule).toMatchObject({
      name: 'No fish on Fridays',
      enabled: true,
      spec: { template: 'exclude', params: { match: is('tags', await fishTag()), scope: { days: ['friday'] }, strength: 'must' } },
    });
  });

  it('names a rule after its description when the name is left empty', async () => {
    await renderLoaded(<RuleEditor onSaved={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }));
    await choose(screen.getByRole('combobox', { name: 'Condition 1 field' }), 'Tag');
    await choose(screen.getByRole('combobox', { name: 'Condition 1 tag group' }), 'Protein');
    await choose(await screen.findByRole('combobox', { name: 'Add protein' }), 'fish');
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));

    await waitFor(async () => expect(await db.rules.count()).toBe(1));
    const [rule] = await db.rules.toArray();
    expect(rule.name).toBe('Never include dishes whose Protein is fish');
  });

  it('offers part and category conditions by name, and saves them as part and category leaves', async () => {
    const { parts } = await ensurePartsAndTagGroups();
    const partOf = (legacy: string) => parts.find((p) => p.legacy === legacy)!.id;
    const rice = (await db.categories.add({ name: 'Rice-based', part_id: partOf('base'), created_at: '' })) as number;
    await renderLoaded(<RuleEditor onSaved={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }));
    await choose(screen.getByRole('combobox', { name: 'Condition 1 field' }), 'Part');
    await choose(await screen.findByRole('combobox', { name: 'Add part' }), 'Curry');
    await userEvent.click(screen.getByRole('button', { name: /Add condition/ }));
    await choose(screen.getByRole('combobox', { name: 'Condition 2 field' }), 'Category');
    await choose(await screen.findByRole('combobox', { name: 'Add category' }), 'Rice-based (Base)');

    expect(screen.getByText('Never include curries in the Rice-based category')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(async () => expect(await db.rules.count()).toBe(1));
    const [rule] = await db.rules.toArray();
    expect(rule.spec).toEqual({ template: 'exclude', params: { match: all(is('part', partOf('curry')), is('category', rice)), strength: 'must' } });
  });

  it('chooses the parts a rule covers by name, and never offers to leave out the first part', async () => {
    const { parts } = await ensurePartsAndTagGroups();
    const partOf = (legacy: string) => parts.find((p) => p.legacy === legacy)!.id;
    const spec: RuleSpecInput = { template: 'skip_when', params: { when: is('protein_tag', 'fish'), skip: [], strength: 'must' } };
    await renderLoaded(<RuleEditor initial={{ name: 'No subzi with fish', spec }} onSaved={vi.fn()} />);

    const leaveOut = await screen.findByRole('group', { name: 'Leave out' });
    await waitFor(() => expect(within(leaveOut).getAllByRole('button').map((b) => b.textContent)).toEqual(['Curry', 'Subzi', 'Extras']));
    await userEvent.click(within(leaveOut).getByRole('button', { name: 'Subzi' }));
    expect(screen.getByText('With dishes with fish, no subzis')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));

    await waitFor(async () => expect(await db.rules.count()).toBe(1));
    expect((await db.rules.toArray())[0].spec.params).toMatchObject({ skip: [partOf('subzi')] });
  });

  it('still edits a condition on a field it no longer offers, as an assistant draft may hold', async () => {
    const spec: RuleSpecInput = { template: 'exclude', params: { match: is('componentType', 'curry'), strength: 'must' } };
    await renderLoaded(<RuleEditor initial={{ name: 'No curries', spec }} onSaved={vi.fn()} />);

    expect(screen.queryByText(/too complex to edit here/)).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Condition 1 field' })).toHaveTextContent('Type');
    expect(screen.getByText('Never include curries')).toBeInTheDocument();
  });

  it('groups the rule types by what they do', async () => {
    await renderLoaded(<RuleEditor onSaved={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Rule type' }));
    for (const label of ['Where and when', 'Keep out', 'Pair and require', 'Count and spread', 'Preference']) {
      expect(await screen.findByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByRole('option', { name: 'Comes with' })).not.toBeInTheDocument();
  });

  it.each([
    ['Sometimes', 3],
    ['Usually', undefined],
  ])('sets how much a preferred rule matters in words: %s', async (level, cost) => {
    const spec = { template: 'require', params: { match: is('protein_tag', 'fish'), strength: 'prefer', cost: level === 'Sometimes' ? undefined : 3 } } as const;
    const id = (await db.rules.add({ name: 'Fish', enabled: true, created_at: '', spec })) as number;
    await renderLoaded(<RuleEditor ruleId={id} initial={{ name: 'Fish', spec }} onSaved={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'How much it matters' })).toHaveTextContent(level === 'Sometimes' ? 'Usually' : 'Sometimes');
    await choose(screen.getByRole('combobox', { name: 'How much it matters' }), level);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => expect((await db.rules.get(id))?.spec.params).toMatchObject({ strength: 'prefer' }));
    if (cost === undefined) expect((await db.rules.get(id))?.spec.params).not.toHaveProperty('cost');
    else expect((await db.rules.get(id))?.spec.params).toHaveProperty('cost', cost);
  });

  it('shows a stored cost of 6 as Often', async () => {
    const spec = { template: 'require', params: { match: is('protein_tag', 'fish'), strength: 'prefer', cost: 6 } } as const;
    await renderLoaded(<RuleEditor initial={{ name: 'Fish', spec }} onSaved={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'How much it matters' })).toHaveTextContent('Often');
  });

  it('uses the same words for the weight of a prefer or avoid rule', async () => {
    const spec = { template: 'prefer', params: { match: is('protein_tag', 'fish'), direction: 'prefer', weight: 4 } } as const;
    const id = (await db.rules.add({ name: 'Fish', enabled: true, created_at: '', spec })) as number;
    await renderLoaded(<RuleEditor ruleId={id} initial={{ name: 'Fish', spec }} onSaved={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'How strongly' })).toHaveTextContent('Strongly');
    await choose(screen.getByRole('combobox', { name: 'How strongly' }), 'Slightly');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => expect((await db.rules.get(id))?.spec.params).toMatchObject({ weight: 1 }));
  });

  it('does not save an incomplete rule and says why', async () => {
    const onSaved = vi.fn();
    await renderLoaded(<RuleEditor onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));

    // The empty name is not an error: it falls back to the rule's description.
    expect(screen.queryByText('Give the rule a name')).not.toBeInTheDocument();
    expect(screen.getByText('Add at least one condition')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(await db.rules.count()).toBe(0);
  });

  it('edits a stored rule and keeps its condition when switching rule type', async () => {
    const id = (await db.rules.add({
      name: 'Fish rule', enabled: true, created_at: '',
      spec: { template: 'exclude', params: { match: is('protein_tag', 'fish'), strength: 'must' } },
    })) as number;
    const onSaved = vi.fn();
    await renderLoaded(<><RuleEditor ruleId={id} initial={{ name: 'Fish rule', spec: (await db.rules.get(id))!.spec }} onSaved={onSaved} /><Toaster /></>);

    await choose(screen.getByRole('combobox', { name: 'Rule type' }), 'How often');
    expect(screen.getByText('Dishes with fish: at most 2 per week')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(await screen.findByText('Rule “Fish rule” saved')).toBeInTheDocument();
    expect((await db.rules.get(id))?.spec).toEqual({
      template: 'limit', params: { match: is('protein_tag', 'fish'), per: 'week', max: 2, strength: 'must' },
    });
  });

  it('shows conditions it cannot edit read-only instead of altering them', async () => {
    const nested = all(is('componentType', 'curry'), any(is('protein_tag', 'fish'), is('protein_tag', 'dal')));
    await renderLoaded(<RuleEditor initial={{ name: 'Nested', spec: { template: 'exclude', params: { match: nested } } }} onSaved={vi.fn()} />);
    expect(screen.getByText(/too complex to edit here/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace with simple conditions' })).toBeInTheDocument();
  });

  it('checks a draft against the library and reports conflicts', async () => {
    const { parts } = await ensurePartsAndTagGroups();
    await addComponent({ name: 'Rice', part_id: parts.find((p) => p.legacy === 'base')!.id, tags: {}, created_at: '' });
    const fish = await fishTag();
    await db.rules.add({
      name: 'No fish', enabled: true, created_at: '',
      spec: { template: 'exclude', params: { match: is('tags', fish), strength: 'must' } },
    });
    await renderLoaded(<RuleEditor initial={{
      name: 'Fish on Friday lunch',
      spec: { template: 'require', params: { match: is('tags', fish), scope: { days: ['friday'], meals: ['lunch'] } } },
    }} onSaved={vi.fn()} />);

    // The check runs by itself once editing pauses.
    expect(await screen.findByText('With this rule, the planner could not meet:', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getAllByText(/— Friday lunch$/).length).toBeGreaterThan(0);
  });

  describe('a rule saved without a name', () => {
    const spec = { template: 'exclude', params: { match: is('protein_tag', 'fish'), strength: 'must' } } as const;
    const open = async (name: string) => {
      const id = (await db.rules.add({ name, enabled: true, created_at: '', spec })) as number;
      await renderLoaded(<RuleEditor ruleId={id} initial={{ name, spec }} onSaved={vi.fn()} />);
      return id;
    };
    const addFriday = () => userEvent.click(within(screen.getByRole('group', { name: 'Days' })).getByRole('button', { name: 'Fri' }));

    it('keeps following its description when it is edited and saved again', async () => {
      const id = await open('Never include dishes with fish');
      await waitFor(() => expect(screen.getByLabelText(/Rule name/)).toHaveValue(''));

      await addFriday();
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

      await waitFor(async () => expect((await db.rules.get(id))?.name).toBe('Never include dishes with fish on Friday'));
    });

    it('keeps a name the user chose', async () => {
      const id = await open('No fish');
      expect(screen.getByLabelText(/Rule name/)).toHaveValue('No fish');

      await addFriday();
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

      await waitFor(async () => expect((await db.rules.get(id))?.spec.params).toMatchObject({ scope: { days: ['friday'] } }));
      expect((await db.rules.get(id))?.name).toBe('No fish');
    });
  });

  it('labels the dishes it offers by their part: a Dessert dish and a dish of Curry renamed "Gravy"', async () => {
    const { parts } = await ensurePartsAndTagGroups();
    const curry = parts.find((p) => p.legacy === 'curry')!;
    const dessert = (await db.parts.add({ name: 'Dessert', position: parts.length, varied: false, created_at: '' } as never)) as number;
    await db.components.add({ name: 'Kheer', part_id: dessert, tags: {}, created_at: '' });
    await db.parts.update(curry.id, { name: 'Gravy' });
    try {
      const requirement: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: 'Add also include these dishes' }));
      const offered = (await screen.findAllByRole('option')).map((o) => o.textContent);
      expect(offered).toEqual(expect.arrayContaining(['Kheer (Dessert)', 'Fish Curry (Gravy)', 'Dal Tadka (Gravy)']));
    } finally {
      await db.parts.update(curry.id, { name: curry.name });
      await db.parts.delete(dessert);
    }
  });

  describe('category fields', () => {
    const optionsOf = async (name: string) => {
      await userEvent.click(screen.getByRole('combobox', { name }));
      return (await screen.findAllByRole('option')).map((o) => o.textContent);
    };

    it('on the converted parts, offers the base categories for a pairing and the extras categories for a requirement', async () => {
      const { parts } = await ensurePartsAndTagGroups();
      const partOf = (legacy: string) => parts.find((p) => p.legacy === legacy)!.id;
      await db.categories.bulkAdd([
        { name: 'Rice-based', part_id: partOf('base'), created_at: '' },
        { name: 'Liquid', part_id: partOf('extra'), created_at: '' },
      ]);
      const pairing: RuleSpecInput = { template: 'pairs_with', params: { match: is('id', 1), categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'P', spec: pairing }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add only with a base from')).toEqual(['Rice-based']);
      cleanup();

      const requirement: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add and an extra from')).toEqual(['Liquid']);
    });

    it('on renamed parts, offers the first part for a pairing and the later parts, labelled, for a requirement', async () => {
      await db.parts.clear();
      const ids = (await db.parts.bulkAdd([
        { name: 'Main', position: 1, varied: true, created_at: '' },
        { name: 'Side', position: 2, varied: true, created_at: '' },
        { name: 'Dessert', position: 3, varied: false, created_at: '' },
      ] as never, { allKeys: true })) as number[];
      await db.categories.bulkAdd([
        { name: 'Rice-based', part_id: ids[0], created_at: '' },
        { name: 'Crunchy', part_id: ids[1], created_at: '' },
        { name: 'Sweet', part_id: ids[2], created_at: '' },
      ]);
      const pairing: RuleSpecInput = { template: 'pairs_with', params: { match: is('id', 1), categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'P', spec: pairing }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add only with a base from')).toEqual(['Rice-based']);
      cleanup();

      const requirement: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add and an extra from')).toEqual(['Crunchy (Side)', 'Sweet (Dessert)']);
    });

    it('never offers a curry category for a requirement while the curry cap rule is stored, and offers it once the cap is deleted', async () => {
      const { parts } = await ensurePartsAndTagGroups();
      const partOf = (legacy: string) => parts.find((p) => p.legacy === legacy)!.id;
      await db.categories.bulkAdd([
        { name: 'Gravy', part_id: partOf('curry'), created_at: '' },
        { name: 'Liquid', part_id: partOf('extra'), created_at: '' },
      ] as never);
      await db.rules.clear();
      for (const cap of capRules(parts)) await db.rules.add({ ...cap, enabled: true, created_at: '' } as RuleRecord);
      const requirement: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [], strength: 'must' } };
      await renderLoaded(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add and an extra from')).toEqual(['Liquid']);
      cleanup();
      await db.rules.clear();
      await renderLoaded(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
      expect(await optionsOf('Add and an extra from')).toEqual(['Gravy (Curry)', 'Liquid (Extras)']);
    });

    it('offers no curry category before the rules have loaded, and none once the stored cap has', async () => {
      const { parts } = await ensurePartsAndTagGroups();
      const partOf = (legacy: string) => parts.find((p) => p.legacy === legacy)!.id;
      await db.categories.bulkAdd([
        { name: 'Gravy', part_id: partOf('curry'), created_at: '' },
        { name: 'Liquid', part_id: partOf('extra'), created_at: '' },
      ] as never);
      await db.rules.clear();
      for (const cap of capRules(parts)) await db.rules.add({ ...cap, enabled: true, created_at: '' } as RuleRecord);
      // The rules answer only when released.
      const real = db.rules.toArray.bind(db.rules);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const spy = vi.spyOn(db.rules, 'toArray').mockImplementation((async () => { await gate; return real(); }) as never);
      try {
        const requirement: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [], strength: 'must' } };
        render(<RuleEditor initial={{ name: 'R', spec: requirement }} onSaved={vi.fn()} />);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(screen.queryByRole('button', { name: /^(Add rule|Save changes)$/ })).not.toBeInTheDocument();
        expect(screen.queryByText('Gravy (Curry)')).not.toBeInTheDocument();
        release();
        await screen.findByRole('button', { name: /^(Add rule|Save changes)$/ });
        expect(await optionsOf('Add and an extra from')).toEqual(['Liquid']);
      } finally {
        release();
        spy.mockRestore();
      }
    });

    it('saves a stored requirement unchanged when nothing was edited', async () => {
      const { parts } = await ensurePartsAndTagGroups();
      const cat = (await db.categories.add({ name: 'Liquid', part_id: parts.find((p) => p.legacy === 'extra')!.id, created_at: '' })) as number;
      const spec: RuleSpecInput = { template: 'require_with', params: { when: is('id', 1), components: [], categories: [cat], strength: 'must' } };
      const id = (await db.rules.add({ name: 'Rasam', enabled: true, created_at: '', spec })) as number;
      await renderLoaded(<RuleEditor ruleId={id} initial={{ name: 'Rasam', spec }} onSaved={vi.fn()} />);
      expect(await screen.findByText('Liquid')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(async () => expect((await db.rules.get(id))?.spec).toEqual(spec));
    });
  });
});

describe('RuleEditor: a rule kept switched off after a delete', () => {
  const kept = (spec: RuleSpecInput) => ({ id: 77, name: 'Kept off', enabled: false, spec, created_at: '' }) as RuleRecord;

  it.each([
    ['require with nothing to match', { template: 'require', params: { match: { any: [] } } } as RuleSpecInput],
    ['pairs_with with no category', { template: 'pairs_with', params: { match: is('frequency', 'rare'), categories: [] } } as RuleSpecInput],
    ['only_allow whose match matches nothing', { template: 'only_allow', params: { match: { any: [] }, parts: [1] } } as RuleSpecInput],
  ])('opens %s, so the person can fix it', async (_name, spec) => {
    await renderLoaded(<RuleEditor initial={kept(spec)} ruleId={77} onSaved={() => {}} />);
    expect(screen.getByLabelText(/Rule name/)).toHaveValue('Kept off');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });
});
