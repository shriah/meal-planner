/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest';
import { useLiveQuery } from 'dexie-react-hooks';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { legacyPartIds, type LegacyParts } from '@/db/parts';
import { addPart } from '@/services/parts-edit';
import type { TagGroupRecord } from '@/types/tags';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { addCategory, deleteCategory, renameCategory } from '@/services/category-db';
import { dayRule, exclusionRule, linkRule as buildLink, pairingRule as buildPairing } from '@/rules';
import * as foodDb from '@/services/food-db';
import { saveComponent } from '@/services/food-db';
import { ComponentRow } from './ComponentRow';
import { ComponentTab } from './ComponentTab';
import { TEST_RULE_PARTS } from '@/rules/test-parts';

// The converted parts, ids 1 to 4 (Base, Curry, Subzi, Extras), as link targets.
const LINK_TARGET = {
  base_dish: { part: 1, kind: 'dish' }, curry_dish: { part: 2, kind: 'dish' }, subzi_dish: { part: 3, kind: 'dish' }, extra_dish: { part: 4, kind: 'dish' },
  base_category: { part: 1, kind: 'category' }, extra_category: { part: 4, kind: 'category' }, curry_category: { part: 2, kind: 'category' },
} as const;
const linkRule = (owner: { id: number; name: string }, link: Parameters<typeof buildLink>[1]) => buildLink(owner, link, TEST_RULE_PARTS.list);
const pairingRule = (owner: { id: number; name: string }, categories: number[]) => buildPairing(owner, categories, TEST_RULE_PARTS.list);

/** Compatible bases are stored as a pairing rule the curry owns. */
const addPairing = (id: number, name: string, baseCategories: number[]) =>
  db.rules.add({ ...pairingRule({ id, name }, baseCategories), enabled: true, created_at: '' });

afterEach(() => {
  cleanup();
});

let P: LegacyParts;

beforeEach(async () => {
  await db.categories.clear();
  await db.components.clear();
  await db.rules.clear();
  // The converted parts keep ids 1 to 4 (LINK_TARGET); a part a test made is removed.
  await db.parts.filter((p) => !p.legacy).delete();
  P = legacyPartIds((await ensurePartsAndTagGroups()).parts);
});

const handlers = { expanded: false, confirmingDelete: false, onExpand: () => {}, onCollapse: () => {}, onRequestDelete: () => {}, onCancelDelete: () => {}, onDelete: () => {} };

describe('ComponentRow category and tags', () => {
  it('shows the category by category_id and the tags by group, from the lookup', async () => {
    const { tagGroups } = await ensurePartsAndTagGroups();
    const dietary = tagGroups.find((g) => g.legacy === 'dietary')!;
    const region = tagGroups.find((g) => g.legacy === 'regional')!;
    const valueId = (group: TagGroupRecord, name: string) => group.values.find((v) => v.name === name)!.id;
    const dessert = await addPart('Dessert');
    const cold = await addCategory({ part_id: dessert, name: 'Cold' });
    await addCategory({ part_id: P.extra, name: 'Liquid' });

    render(
      <ComponentRow
        component={{
          id: 1, name: 'Kulfi', part_id: dessert, category_id: cold,
          tags: { [dietary.id]: [valueId(dietary, 'veg')], [region.id]: [valueId(region, 'north-indian')] }, created_at: '',
        }}
        {...handlers}
      />,
    );

    expect(await screen.findByText('Cold')).toBeInTheDocument();
    // The tag groups load apart from the categories.
    expect(await screen.findByText('veg')).toBeInTheDocument();
    expect(screen.getByText('north-indian')).toBeInTheDocument();
    expect(screen.queryByText('Liquid')).not.toBeInTheDocument();
  });

  it('reads as one line, by group, without a "none"', async () => {
    const { tagGroups } = await ensurePartsAndTagGroups();
    const tagsOf = (wanted: Record<string, string[]>) => Object.fromEntries(Object.entries(wanted).map(([legacy, names]) => {
      const group = tagGroups.find((g) => g.legacy === legacy)!;
      return [group.id, names.map((name) => group.values.find((v) => v.name === name)!.id)];
    }));
    const rice = await addCategory({ part_id: P.base, name: 'Rice-based' });
    render(
      <ComponentRow
        component={{ id: 1, name: 'Jeera Rice', part_id: P.base, category_id: rice, tags: tagsOf({ dietary: ['veg', 'vegan'], protein: ['none'], regional: ['north-indian'] }), created_at: '' }}
        {...handlers}
      />,
    );
    expect((await screen.findByText('Rice-based')).closest('p')).toHaveTextContent(/^Rice-based · veg, vegan · north-indian$/);
  });

  it('opens the edit form, on its own part, for a dish of a part without a converted type', async () => {
    const dessert = await addPart('Dessert');
    render(
      <ComponentRow
        component={{ id: 1, name: 'Kulfi', part_id: dessert, tags: {}, created_at: '' }}
        {...handlers}
        expanded
      />,
    );
    expect(await screen.findByRole('textbox', { name: /name/i })).toHaveValue('Kulfi');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Part' })).toHaveTextContent('Dessert'));
  });
});

describe('ComponentRow curry compatibility summary', () => {
  it('shows only the extra-category summary for extra rows', async () => {
    const liquidId = await addCategory({ part_id: P.extra, name: 'Liquid' });
    await addCategory({ part_id: P.base, name: 'Rice Plates' });

    render(
      <ComponentRow
        component={{
          id: 1,
          name: 'Rasam',
          part_id: P.extra, tags: {},
          category_id: liquidId,
          created_at: new Date().toISOString(),
        }}
        expanded={false}
        confirmingDelete={false}
        onExpand={() => {}}
        onCollapse={() => {}}
        onRequestDelete={() => {}}
        onCancelDelete={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(await screen.findByText('Liquid')).toBeInTheDocument();
    expect(screen.queryByText('Rice Plates')).toBeNull();
  });

  it('shows collapsed compatible base labels for curry rows', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'Rice Plates' });
    const breadId = await addCategory({ part_id: P.base, name: 'Flatbreads' });

    await addPairing(1, 'Sambar', [riceId, breadId]);
    render(
      <ComponentRow
        component={{
          id: 1,
          name: 'Sambar',
          part_id: P.curry, tags: {},
          created_at: new Date().toISOString(),
        }}
        expanded={false}
        confirmingDelete={false}
        onExpand={() => {}}
        onCollapse={() => {}}
        onRequestDelete={() => {}}
        onCancelDelete={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(await screen.findByText('Only with Rice Plates, Flatbreads')).toBeInTheDocument();
  });

  it('resolves curry summary labels from live category records after rename', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'Rice Plates' });

    await addPairing(1, 'Sambar', [riceId]);
    render(
      <ComponentRow
        component={{
          id: 1,
          name: 'Sambar',
          part_id: P.curry, tags: {},
          created_at: new Date().toISOString(),
        }}
        expanded={false}
        confirmingDelete={false}
        onExpand={() => {}}
        onCollapse={() => {}}
        onRequestDelete={() => {}}
        onCancelDelete={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(await screen.findByText('Only with Rice Plates')).toBeInTheDocument();

    await renameCategory(riceId, 'Steamed rice');

    await waitFor(() => {
      expect(screen.getByText('Only with Steamed rice')).toBeInTheDocument();
    });
  });

  it('shows a warning badge for a dish that is never planned automatically, and its days', async () => {
    await db.rules.bulkAdd([
      { ...exclusionRule({ id: 1, name: 'Tomato Curry' }), enabled: true, created_at: '' },
      { ...dayRule({ id: 1, name: 'Tomato Curry' }, ['saturday', 'sunday']), enabled: true, created_at: '' },
    ]);

    render(
      <ComponentRow
        component={{
          id: 1,
          name: 'Tomato Curry',
          part_id: P.curry, tags: {},
          created_at: new Date().toISOString(),
        }}
        expanded={false}
        confirmingDelete={false}
        onExpand={() => {}}
        onCollapse={() => {}}
        onRequestDelete={() => {}}
        onCancelDelete={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(await screen.findByText(/not auto-selected/i)).toBeInTheDocument();
    expect(screen.getByText('Weekends')).toBeInTheDocument();
  });

  it('shows no summary or warning for a curry without a pairing, which goes with any base', async () => {
    await addCategory({ part_id: P.base, name: 'Rice Plates' });

    render(
      <ComponentRow
        component={{
          id: 1,
          name: 'Any Base Curry',
          part_id: P.curry, tags: {},
          created_at: new Date().toISOString(),
        }}
        expanded={false}
        confirmingDelete={false}
        onExpand={() => {}}
        onCollapse={() => {}}
        onRequestDelete={() => {}}
        onCancelDelete={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(await screen.findByText('Any Base Curry')).toBeInTheDocument();
    expect(screen.queryByText(/not auto-selected/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rice Plates/)).not.toBeInTheDocument();
  });

  it('drops the category summary when its last base category is deleted', async () => {
    const riceId = await addCategory({ part_id: P.base, name: 'Rice Plates' });
    const curryId = await saveComponent(undefined, {
      name: 'Tomato Curry',
      part_id: P.curry, tags: {},
      created_at: new Date().toISOString(),
    }, {}, [{ kind: 'add', link: { mode: 'with', target: LINK_TARGET.base_category, values: [riceId], strength: 'always' } }]);

    function LiveRow() {
      const component = useLiveQuery(() => db.components.get(curryId), [curryId], undefined);

      if (!component) {
        return null;
      }

      return (
        <ComponentRow
          component={component}
          expanded={false}
          confirmingDelete={false}
          onExpand={() => {}}
          onCollapse={() => {}}
          onRequestDelete={() => {}}
          onCancelDelete={() => {}}
          onDelete={() => {}}
        />
      );
    }

    render(<LiveRow />);

    expect(await screen.findByText('Only with Rice Plates')).toBeInTheDocument();

    await deleteCategory(riceId);

    await waitFor(() => {
      expect(screen.queryByText(/Rice Plates/)).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/not auto-selected/i)).not.toBeInTheDocument();
  });

  it.each([
    ['frequent', 'Frequent'],
    ['rare', 'Rare'],
  ] as const)('shows a %s dish with a "%s" badge, and no badge for normal', async (frequency, label) => {
    const base = {
      id: 1, name: 'Dal', part_id: P.curry, tags: {}, created_at: new Date().toISOString(),
    };
    const handlers = { expanded: false, confirmingDelete: false, onExpand: () => {}, onCollapse: () => {}, onRequestDelete: () => {}, onCancelDelete: () => {}, onDelete: () => {} };
    const { rerender } = render(<ComponentRow component={{ ...base, frequency }} {...handlers} />);
    expect(await screen.findByText(label)).toBeInTheDocument();

    rerender(<ComponentRow component={{ ...base, frequency: 'normal' }} {...handlers} />);
    await waitFor(() => expect(screen.queryByText(label)).not.toBeInTheDocument());
  });
});

describe('ComponentTab library lookup', () => {
  it('renders 25 rows from one lookup', async () => {
    // Stored dishes are in their part (the tab lists a part's dishes).
    const dish = (name: string, type: 'base' | 'curry') =>
      ({ name, part_id: P[type], tags: {}, created_at: '' });
    const idliId = (await db.components.add(dish('Idli', 'base'))) as number;
    for (let i = 1; i <= 30; i++) {
      const id = (await db.components.add(dish(`Curry ${String(i).padStart(2, '0')}`, 'curry'))) as number;
      if (i === 1) {
        await db.rules.add({ ...linkRule({ id, name: `Curry 01` }, { mode: 'with', target: LINK_TARGET.base_dish, values: [idliId] }), enabled: true, created_at: '' });
      }
    }
    const spy = vi.spyOn(foodDb, 'getAllComponents');
    render(<ComponentTab partId={P.curry} label="Curry" />);

    expect(await screen.findByText('Only with Idli')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Delete Curry/ })).toHaveLength(25);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
