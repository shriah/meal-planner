// Rules stored before rules named parts hold today's component types. They reach the planner as rules about parts:
// every `role` and `componentType` leaf is rewritten to a `part` leaf. Conversion only; stored rules are not changed.
import type { Constraint, Matcher, PlannerPart } from '@/planner';
import { isLeaf } from '@/planner';
type StartingPart = NonNullable<PlannerPart['legacy']>;
/** A converted part, by the old component type it was made from (`PlannerPart.legacy`). */
type ComponentType = Exclude<StartingPart, 'side'>;
import type { Names } from './describe';

/** The part id of each component type (same shape as `LegacyParts` in `src/db/parts.ts`). */
export type LegacyParts = Record<ComponentType, number>;

/** The parts a rule set is compiled against: the planner's parts in meal order, and the legacy type-to-part ids. */
export interface RuleParts {
  list: readonly PlannerPart[];
  /** The converted type-to-part ids. Absent for parts that are not the converted four: a rule that still names a component type cannot then be planned. */
  legacy?: LegacyParts;
}

/**
 * The part id of each component type, read from the stored `legacy` markers, or undefined unless all four converted
 * parts are still in the library (any of them can be deleted). Only rules stored before rules named parts need this.
 */
export function typePartIds(parts: readonly { id: number; legacy?: StartingPart }[]): LegacyParts | undefined {
  const ids: Partial<Record<StartingPart, number>> = {};
  for (const p of parts) if (p.legacy) ids[p.legacy] ??= p.id;
  return ids.base !== undefined && ids.curry !== undefined && ids.subzi !== undefined && ids.extra !== undefined
    ? { base: ids.base, curry: ids.curry, subzi: ids.subzi, extra: ids.extra } : undefined;
}

/**
 * The parts a stored rule set is compiled against, `list` in meal order. Rules still naming a component type are
 * rewritten to parts only while all four converted parts exist; otherwise such a rule is named as not planned.
 */
export function rulePartsOf(list: readonly PlannerPart[]): RuleParts {
  const legacy = typePartIds(list);
  return legacy ? { list, legacy } : { list };
}

/** A matcher as planning reads it over `parts`: a `role` or `componentType` leaf names the part it was converted to. */
export function matcherOverParts(m: Matcher, parts: RuleParts): Matcher {
  return parts.legacy ? toPartMatcher(m, parts.legacy) : m;
}

/** Rewrites every `role` and `componentType` leaf (eq, neq, in) to the same op on `part`. Other leaves are unchanged. */
export function toPartMatcher(m: Matcher, legacy: LegacyParts): Matcher {
  if (isLeaf(m)) {
    if (m.field !== 'role' && m.field !== 'componentType') return m;
    const value = Array.isArray(m.value) ? m.value.map((t) => legacy[t as ComponentType]) : legacy[m.value as ComponentType];
    return { field: 'part', op: m.op, value } as Matcher;
  }
  if ('all' in m) return { all: m.all.map((x) => toPartMatcher(x, legacy)) };
  if ('any' in m) return { any: m.any.map((x) => toPartMatcher(x, legacy)) };
  return { not: toPartMatcher(m.not, legacy) };
}

/** The constraint with every matcher it holds rewritten by `toPartMatcher`. */
export function constraintOverParts(c: Constraint, legacy: LegacyParts): Constraint {
  const over = (m: Matcher) => toPartMatcher(m, legacy);
  switch (c.kind) {
    case 'count': return { ...c, select: over(c.select), ...(c.when && { when: { exists: over(c.when.exists) } }) };
    case 'prefer': return { ...c, select: over(c.select) };
    case 'pair': return { ...c, when: over(c.when), of: over(c.of), ...(c.inMeal && { inMeal: c.inMeal.map(over) }) };
  }
}

interface Named { id: number; name: string }

/**
 * Names for describing rules over a library: dishes, categories and parts by id, with the parts in meal order. The
 * categories of the curry types (those of the starting Curry part, found by its stored marker) read before the noun
 * ("lentil curries"), as `curry_category` did.
 */
export function libraryNames(lib: { dishes: readonly Named[]; categories: readonly (Named & { part_id?: number })[]; parts: readonly (Named & { legacy?: string })[]; tagGroups?: readonly (Named & { values: readonly Named[] })[] }): Names {
  const dish = new Map(lib.dishes.map((d) => [d.id, d.name]));
  const category = new Map(lib.categories.map((c) => [c.id, c.name]));
  const categoryPart = new Map(lib.categories.flatMap((c) => (c.part_id === undefined ? [] : [[c.id, c.part_id] as const])));
  const part = new Map(lib.parts.map((p) => [p.id, p.name]));
  const tagGroup = new Map((lib.tagGroups ?? []).map((g) => [g.id, g.name]));
  const tagValue = new Map((lib.tagGroups ?? []).map((g) => [g.id, new Map(g.values.map((v) => [v.id, v.name]))]));
  const curryPart = lib.parts.find((p) => p.legacy === 'curry')?.id;
  const types = new Set(lib.categories.filter((c) => curryPart !== undefined && c.part_id === curryPart).map((c) => c.id));
  return {
    component: (id) => dish.get(id),
    baseCategory: (id) => category.get(id),
    extraCategory: (id) => category.get(id),
    part: (id) => part.get(id),
    category: (id) => category.get(id),
    categoryPart: (id) => categoryPart.get(id),
    categoryIsType: (id) => types.has(id),
    tag: (group, value) => tagValue.get(group)?.get(value),
    tagGroup: (group) => tagGroup.get(group),
    ...(lib.parts.length > 0 && { firstPart: lib.parts[0].id }),
  };
}
