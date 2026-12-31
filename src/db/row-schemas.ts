import { z } from 'zod';
import { ALL_DAYS } from '@/types/plan';
import { FREQUENCIES } from '@/types/component';
import { SHOP_GROUPS } from '@/types/ingredient';

// What a stored row must hold for the app to run, checked when rows come from outside (a restored snapshot). The rows are
// today's, after the upgrades. Unknown fields are allowed and kept, so an added optional field needs nothing here; change a
// schema when an upgrade changes the shape of a row the app relies on.

const id = z.int().positive();
const idsByKey = z.record(z.string(), z.array(id));
const position = z.number();

const plan = z.looseObject({
  slots: z.array(z.looseObject({
    day: z.enum(ALL_DAYS),
    meal_slot: z.enum(['breakfast', 'lunch', 'dinner']),
    parts: idsByKey,
    skipped: z.literal(true).optional(),
    skippedBy: id.optional(),
    unskipped: z.literal(true).optional(),
    leftovers: z.record(z.string(), z.string()).optional(),
  })),
});

/** By table name. A table without a schema gets only the checks every table gets (`src/services/snapshot.ts`). */
export const ROW_SCHEMAS: Partial<Record<string, z.ZodType>> = {
  // An upgrade leaves a dish it cannot give a part as it was, so the part and tags may be missing.
  components: z.looseObject({
    id,
    name: z.string(),
    part_id: id.optional(),
    category_id: id.nullish(),
    tags: idsByKey.optional(),
    frequency: z.enum(FREQUENCIES).optional(),
    notes: z.string().optional(),
    ingredients: z.array(z.string()).optional(),
  }),
  categories: z.looseObject({ id, name: z.string(), part_id: id.optional() }),
  parts: z.looseObject({ id, name: z.string(), position, varied: z.boolean() }),
  tag_groups: z.looseObject({ id, name: z.string(), position, multiple: z.boolean(), values: z.array(z.looseObject({ id, name: z.string() })) }),
  // `spec` is not checked: every reader parses it, and planning names and skips one it cannot read.
  rules: z.looseObject({ id, name: z.string(), enabled: z.boolean(), owner_component_id: id.optional() }),
  saved_plans: z.looseObject({ id, week_start: z.iso.date(), slots: plan, locks: idsByKey }),
  active_plan: z.looseObject({ id: z.literal('current'), plan, locks: idsByKey }),
  notices: z.looseObject({
    id: z.string(),
    dropped: z.array(z.looseObject({ name: z.string(), reason: z.string() })),
    changed: z.array(z.looseObject({ id, name: z.string(), reason: z.string() })).optional(),
    dismissed: z.boolean(),
  }),
  app_state: z.looseObject({ id: z.literal('app'), initialised: z.boolean(), setup: z.enum(['pending', 'done', 'skipped']).optional() }),
  ingredients: z.looseObject({ key: z.string(), name: z.string(), group: z.enum(SHOP_GROUPS.map((g) => g.id)) }),
  shopping_lists: z.looseObject({ week_start: z.iso.date(), ticked: z.array(z.string()), own: z.array(z.string()) }),
};
