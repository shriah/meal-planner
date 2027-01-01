// Rule templates: the user-facing rule types. Each compiles to planner constraints, describes
// itself, and lists the ids it references. Adding a rule type means adding a template here.
import { z } from 'zod';
import {
  DAYS, MEALS, MatcherSchema, TRUE, all, is, isLeaf, not, oneOf,
  type Bounds, type Constraint, type Day, type FieldKey, type GroupBy, type Matcher,
} from '@/planner';
import { describeMatcher, describeScope, describeWhen, partNames, singularNoun, pluralNoun, whenParts, type Names } from './describe';
import { nearestLevel } from './levels';

// ─── Shared params ────────────────────────────────────────────────────────────

export const ScopeSchema = z
  .object({ days: z.array(z.enum(DAYS)).min(1).optional(), meals: z.array(z.enum(MEALS)).min(1).optional() })
  .strict();
export type Scope = z.infer<typeof ScopeSchema>;

/** `must` rules are hard; `prefer` rules are soft and may be broken when they conflict with others. */
const StrengthSchema = z.enum(['must', 'prefer']).default('must');
export type Strength = z.infer<typeof StrengthSchema>;

/**
 * Soft cost per unit for `prefer` rules without their own `cost`. The default preferences (want a
 * curry, variety, …) set lower costs, so a user's preference wins over them unless told otherwise.
 */
export const PREFER_COST = 10;

/** How much breaking a `prefer` rule costs per unit, 1–10; PREFER_COST when left out. Ignored for `must`. */
const CostSchema = z.number().int().min(1).max(10).optional();

const count = z.number().int().min(0);
const ids = z.array(z.number().int());
/** Part ids, at least one. */
const partIds = z.array(z.number().int()).min(1);

// ─── Params per template ──────────────────────────────────────────────────────

const ExcludeParams = z.object({ match: MatcherSchema, scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema }).strict();

const OnlyAllowParams = z
  .object({ match: MatcherSchema, parts: partIds, scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const RequireParams = z
  .object({ match: MatcherSchema, min: z.number().int().min(1).default(1), scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const LimitParams = z
  .object({
    match: MatcherSchema,
    per: z.enum(['meal', 'day', 'week']),
    min: count.optional(),
    max: count.optional(),
    scope: ScopeSchema.optional(),
    strength: StrengthSchema, cost: CostSchema,
  })
  .strict()
  .refine((p) => p.min !== undefined || p.max !== undefined, { error: 'set a minimum, a maximum, or both', path: ['max'] })
  .refine((p) => p.min === undefined || p.max === undefined || p.min <= p.max, { error: 'minimum must not exceed maximum', path: ['min'] });

const NoRepeatParams = z
  .object({
    match: MatcherSchema,
    /** `week`: at most once in the week; a number k: not again within k consecutive days. */
    within: z.union([z.literal('week'), z.number().int().min(2).max(DAYS.length - 1)]).default('week'),
    /** The parts counted; every part when left out. */
    parts: partIds.optional(),
    scope: ScopeSchema.optional(),
    strength: StrengthSchema, cost: CostSchema,
  })
  .strict();

const AllowedMealsParams = z
  .object({ match: MatcherSchema, meals: z.array(z.enum(MEALS)).min(1), days: z.array(z.enum(DAYS)).min(1).optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const SkipWhenParams = z
  // The parts left out; never the first part, which `compileRules` checks against the parts.
  .object({ when: MatcherSchema, skip: partIds, scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const RequireWithParams = z
  .object({
    when: MatcherSchema,
    components: ids.default([]),
    /** Categories one dish of which is added too; each category belongs to one part. */
    categories: ids.default([]),
    scope: ScopeSchema.optional(),
    strength: StrengthSchema, cost: CostSchema,
  })
  .strict()
  .refine((p) => p.components.length + p.categories.length > 0, { error: 'choose at least one component or category', path: ['components'] });

const PairsWithParams = z
  // Categories of the first part.
  .object({ match: MatcherSchema, categories: ids.min(1), scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const ids1 = z.array(z.number().int()).min(1);
/**
 * The dishes a "comes with" link waits for, keyed by part id: every part named must hold one of its dishes. Never the
 * part it brings into (checked here) or the first part (checked by `compileRules` against the parts).
 */
const WhenSchema = z.record(z.string().regex(/^\d+$/, 'a part id'), ids1)
  .refine((w) => Object.keys(w).length > 0, { error: 'name a part to wait for' });

/** The part a link's `of` brings into: its first leaf, `part` eq. */
export function ofPart(of: Matcher): number | undefined {
  const first = 'all' in of ? of.all[0] : undefined;
  return first && isLeaf(first) && first.field === 'part' && first.op === 'eq' ? (first.value as number) : undefined;
}

const ComesWithParams = z
  .object({ match: MatcherSchema, of: MatcherSchema, when: WhenSchema.optional(), scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict()
  // The scorer takes the pair's part from the first candidate, so `of` must pin one part.
  .refine((p) => ofPart(p.of) !== undefined, { error: 'name one part first, then the dishes', path: ['of'] })
  .refine((p) => !p.when || !(String(ofPart(p.of)) in p.when), { error: 'a link cannot bring a dish into a part it waits for', path: ['when'] });

const AllowedDaysParams = z
  .object({ match: MatcherSchema, days: z.array(z.enum(DAYS)).min(1), strength: StrengthSchema, cost: CostSchema })
  .strict();

const AvoidWithParams = z
  .object({ match: MatcherSchema, with: MatcherSchema, scope: ScopeSchema.optional(), strength: StrengthSchema, cost: CostSchema })
  .strict();

const PreferParams = z
  .object({ match: MatcherSchema, direction: z.enum(['prefer', 'avoid']), weight: z.number().int().min(1).max(10).default(2) })
  .strict();

const CHOOSE_MEALS = 'choose the days or the meals to skip';
const SkipMealParams = z
  // No scope would skip the whole week.
  .object({ scope: z.strictObject(ScopeSchema.shape, { error: CHOOSE_MEALS }).refine((s) => !!(s.days || s.meals), { error: CHOOSE_MEALS }) })
  .strict();

export const RuleSpecSchema = z.discriminatedUnion('template', [
  z.object({ template: z.literal('exclude'), params: ExcludeParams }).strict(),
  z.object({ template: z.literal('only_allow'), params: OnlyAllowParams }).strict(),
  z.object({ template: z.literal('require'), params: RequireParams }).strict(),
  z.object({ template: z.literal('limit'), params: LimitParams }).strict(),
  z.object({ template: z.literal('no_repeat'), params: NoRepeatParams }).strict(),
  z.object({ template: z.literal('allowed_meals'), params: AllowedMealsParams }).strict(),
  z.object({ template: z.literal('skip_when'), params: SkipWhenParams }).strict(),
  z.object({ template: z.literal('require_with'), params: RequireWithParams }).strict(),
  z.object({ template: z.literal('pairs_with'), params: PairsWithParams }).strict(),
  z.object({ template: z.literal('comes_with'), params: ComesWithParams }).strict(),
  z.object({ template: z.literal('avoid_with'), params: AvoidWithParams }).strict(),
  z.object({ template: z.literal('allowed_days'), params: AllowedDaysParams }).strict(),
  z.object({ template: z.literal('prefer'), params: PreferParams }).strict(),
  z.object({ template: z.literal('skip_meal'), params: SkipMealParams }).strict(),
]);

/** A validated rule definition. `RuleSpecInput` is what may be stored or built by a form (defaults optional). */
export type RuleSpec = z.infer<typeof RuleSpecSchema>;
export type RuleSpecInput = z.input<typeof RuleSpecSchema>;
export type TemplateId = RuleSpec['template'];
export type ParamsOf<T extends TemplateId> = Extract<RuleSpec, { template: T }>['params'];

// ─── Compilation helpers ──────────────────────────────────────────────────────

/** A constraint without the identity fields, which the rule compiler assigns. */
type Body<C> = C extends unknown ? Omit<C, 'id' | 'label' | 'origin' | 'ruleId'> : never;
export type ConstraintBody = Body<Constraint>;

function bounds(strength: Strength, min?: number, max?: number): { bounds: Bounds; costs?: { min: number; max: number } } {
  if (strength === 'must') return { bounds: { hardMin: min, hardMax: max } };
  return { bounds: { softMin: min, softMax: max }, costs: { min: PREFER_COST, max: PREFER_COST } };
}

/** Day / meal restrictions as matcher conditions, for groups that cannot be scoped (week, per component). */
function scopeConditions(scope: Scope | undefined): Matcher[] {
  const out: Matcher[] = [];
  if (scope?.days) out.push(oneOf('day', scope.days));
  if (scope?.meals) out.push(oneOf('meal', scope.meals));
  return out;
}

const slotCount = (select: Matcher, scope: Scope | undefined, strength: Strength, min?: number, max?: number, when?: Matcher): ConstraintBody => ({
  kind: 'count', select, groupBy: 'slot', ...(scope && { scope }), ...(when && { when: { exists: when } }), ...bounds(strength, min, max),
});

/** The dishes, categories, parts and tag values a rule names by id. */
export interface Refs { components: number[]; categories: number[]; parts: number[]; tags: { group: number; value: number }[] }

/** What a matcher field names by id, or undefined when it names none. The one place that maps fields to references. */
export function refKindOf(field: FieldKey): keyof Refs | undefined {
  if (field === 'id') return 'components';
  if (field === 'category' || field === 'base_category_id' || field === 'extra_category_id') return 'categories';
  if (field === 'part') return 'parts';
  if (field === 'tags') return 'tags';
  return undefined;
}

/** A tag value `"<group>:<value>"` read as ids, or undefined when it is not one. */
export function parseTagValue(v: unknown): { group: number; value: number } | undefined {
  const [group, value] = String(v).split(':').map(Number);
  return Number.isFinite(group) && Number.isFinite(value) ? { group, value } : undefined;
}

function matcherRefs(m: Matcher, out: Refs): Refs {
  if (isLeaf(m)) {
    const values = Array.isArray(m.value) ? m.value : [m.value];
    const kind = refKindOf(m.field);
    if (kind === 'tags') {
      for (const v of values) {
        const tag = parseTagValue(v);
        if (tag) out.tags.push(tag);
      }
    } else if (kind) out[kind].push(...(values as number[]));
  } else if ('all' in m) m.all.forEach((x) => matcherRefs(x, out));
  else if ('any' in m) m.any.forEach((x) => matcherRefs(x, out));
  else matcherRefs(m.not, out);
  return out;
}
const refsOf = (...ms: Matcher[]): Refs => ms.reduce((acc, m) => matcherRefs(m, acc), { components: [], categories: [], parts: [], tags: [] } as Refs);
/** The refs of `ms` with `parts` added. */
const withParts = (parts: readonly number[] | undefined, ...ms: Matcher[]): Refs => {
  const r = refsOf(...ms);
  r.parts.push(...(parts ?? []));
  return r;
};

/** One matcher per part of a link's condition, in part id order. */
const whenMatchers = (when: Record<string, number[]>): Matcher[] =>
  whenParts(when).map(([part, dishes]) => all(is('part', part), oneOf('id', dishes)));

/** What compiling needs beyond a rule's own params: the first part, which a pairing's categories belong to. */
export interface CompileContext { firstPart?: number }

/** The first part's plural noun ("bases"), or "dishes" when it cannot be named. */
const firstPartNoun = (n: Names) => {
  const name = n.firstPart === undefined ? undefined : n.part?.(n.firstPart);
  return name === undefined ? 'dishes' : pluralNoun(name);
};
/** "an extra from Liquid", or "a dish from Liquid" when the category's part cannot be named. */
const fromCategory = (id: number, n: Names) => {
  const part = n.categoryPart?.(id);
  const partName = part === undefined ? undefined : n.part?.(part);
  const noun = partName === undefined ? 'dish' : singularNoun(partName);
  return `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun} from ${n.category?.(id) ?? `category #${id}`}`;
};

const strengthWord = (s: Strength) => (s === 'must' ? '' : ' (preferred)');
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "curries, subzis and extras". */
const partList = (parts: readonly number[], names: Names) => {
  const words = partNames(parts, names);
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
};

/** "breakfast on weekdays", "lunch and dinner on Friday", "every meal on weekends". */
const mealsNamed = (scope: Scope | undefined) => {
  const joined = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const inOrder = DAYS.filter((d) => scope?.days?.includes(d));
  const same = (days: readonly Day[]) => inOrder.join() === days.join();
  const on = !inOrder.length || inOrder.length === DAYS.length ? '' : ` on ${same(DAYS.slice(0, 5)) ? 'weekdays' : same(DAYS.slice(5)) ? 'weekends' : joined(inOrder.map(sentence))}`;
  return `${scope?.meals ? joined(MEALS.filter((m) => scope.meals!.includes(m))) : 'every meal'}${on}`;
};

// ─── Templates ────────────────────────────────────────────────────────────────

export interface RuleTemplate<P> {
  label: string;
  summary: string;
  compile(params: P, ctx: CompileContext): ConstraintBody[];
  describe(params: P, names: Names): string;
  references(params: P): Refs;
}

export const TEMPLATES: { [T in TemplateId]: RuleTemplate<ParamsOf<T>> } = {
  exclude: {
    label: 'Never include',
    summary: 'Matching components are never placed in the chosen days and meals.',
    compile: (p) => [slotCount(p.match, p.scope, p.strength, undefined, 0)],
    describe: (p, n) => `Never include ${describeMatcher(p.match, n)}${describeScope(p.scope)}${strengthWord(p.strength)}`,
    references: (p) => refsOf(p.match),
  },
  only_allow: {
    label: 'Only allow',
    summary: 'In the chosen days and meals, the chosen roles may only hold matching components.',
    compile: (p) => p.parts.map((part) => slotCount(all(is('part', part), not(p.match)), p.scope, p.strength, undefined, 0)),
    describe: (p, n) => `${sentence(partList(p.parts, n))}${describeScope(p.scope)}: only ${describeMatcher(p.match, n)}${strengthWord(p.strength)}`,
    references: (p) => withParts(p.parts, p.match),
  },
  require: {
    label: 'Always include',
    summary: 'Every meal in the chosen days and meals includes a matching component.',
    compile: (p) => [slotCount(p.match, p.scope, p.strength, p.min)],
    // A rule kept switched off after what it asked for was deleted matches nothing: say so, not "include nothing".
    describe: (p, n) => 'any' in p.match && p.match.any.length === 0
      ? `Always include a dish (none chosen yet)${describeScope(p.scope)}${strengthWord(p.strength)}`
      : `Always include ${p.min > 1 ? `at least ${p.min} ` : ''}${describeMatcher(p.match, n)}${describeScope(p.scope)}${strengthWord(p.strength)}`,
    references: (p) => refsOf(p.match),
  },
  limit: {
    label: 'How often',
    summary: 'Bound how many matching components appear per meal, per day or per week.',
    compile: (p) => {
      if (p.per === 'meal') return [slotCount(p.match, p.scope, p.strength, p.min, p.max)];
      // Day groups can be scoped by day; meal restrictions (and all restrictions for weeks) filter what is counted.
      const groupBy: GroupBy = p.per === 'day' ? 'day' : 'plan';
      const daysAsGroups = p.per === 'day' && p.scope?.days;
      const select = all(p.match, ...scopeConditions(daysAsGroups ? { meals: p.scope?.meals } : p.scope));
      // An upper bound counted over days or the week is how often a dish appears.
      return [{ kind: 'count', select, groupBy, ...(daysAsGroups && { scope: { days: p.scope!.days } }), ...bounds(p.strength, p.min, p.max), ...(p.max !== undefined && { level: 'frequency' as const }) }];
    },
    describe: (p, n) => {
      const range = p.min !== undefined && p.max !== undefined ? (p.min === p.max ? `exactly ${p.min}` : `${p.min}–${p.max}`)
        : p.min !== undefined ? `at least ${p.min}` : `at most ${p.max}`;
      // "Dishes with fish: at least 1 per day" reads correctly for any count.
      return `${sentence(describeMatcher(p.match, n))}: ${range} per ${p.per}${describeScope(p.scope)}${strengthWord(p.strength)}`;
    },
    references: (p) => refsOf(p.match),
  },
  no_repeat: {
    label: 'No repeats',
    summary: 'The same matching component is not used twice in the week, or within a number of days.',
    compile: (p) => [{
      kind: 'count',
      select: all(p.match, ...(p.parts ? [oneOf('part', p.parts)] : []), ...scopeConditions(p.scope)),
      groupBy: p.within === 'week' ? 'component' : ['component', { days: p.within }],
      ...bounds(p.strength, undefined, 1),
      level: 'frequency',
    }],
    describe: (p, n) => `Don't repeat ${describeMatcher(p.match, n)} ${p.within === 'week' ? 'in the week' : `within ${p.within} days`}${describeScope(p.scope)}${strengthWord(p.strength)}`,
    references: (p) => withParts(p.parts, p.match),
  },
  allowed_meals: {
    label: 'Only at certain meals',
    summary: 'Matching components may only be placed at the chosen meals.',
    compile: (p) => [{
      kind: 'count',
      select: all(p.match, not(oneOf('meal', p.meals)), ...scopeConditions({ days: p.days })),
      groupBy: 'slot',
      ...bounds(p.strength, undefined, 0),
    }],
    describe: (p, n) => sentence(`${describeMatcher(p.match, n)} only at ${p.meals.join(' or ')}${describeScope({ days: p.days })}${strengthWord(p.strength)}`),
    references: (p) => refsOf(p.match),
  },
  skip_when: {
    label: 'Leave out when',
    summary: 'When a meal contains a matching component, leave out the chosen roles.',
    compile: (p) => p.skip.map((part) => slotCount(is('part', part), p.scope, p.strength, undefined, 0, p.when)),
    describe: (p, n) => `With ${describeMatcher(p.when, n)}, no ${partList(p.skip, n)}${describeScope(p.scope)}${strengthWord(p.strength)}`,
    references: (p) => withParts(p.skip, p.when),
  },
  require_with: {
    label: 'Also include when',
    summary: 'When a meal contains a matching component, it must also include the chosen components or extras.',
    compile: (p) => [
      // A pairing is a pair constraint, which carries its own cost; `compileSpec` leaves it alone.
      ...p.components.map((component): ConstraintBody => ({
        kind: 'pair', when: p.when, of: is('id', component), ...(p.scope && { scope: p.scope }), strength: p.strength,
        ...(p.strength === 'prefer' && { cost: p.cost ?? PREFER_COST }),
      })),
      // A category belongs to one part, so naming it names the part too.
      ...p.categories.map((cat) => slotCount(is('category', cat), p.scope, p.strength, 1, undefined, p.when)),
    ],
    describe: (p, n) => {
      const wanted = [
        ...p.components.map((id) => n.component?.(id) ?? `component #${id}`),
        ...p.categories.map((id) => fromCategory(id, n)),
      ];
      return `With ${describeMatcher(p.when, n)}, also include ${wanted.join(' and ')}${describeScope(p.scope)}${strengthWord(p.strength)}`;
    },
    references: (p) => {
      const r = refsOf(p.when);
      r.components.push(...p.components);
      r.categories.push(...p.categories);
      return r;
    },
  },
  comes_with: {
    label: 'Comes with',
    summary: 'When a meal contains a matching dish, it must also include one of the dishes named.',
    compile: (p) => [{
      kind: 'pair', when: p.match, of: p.of, ...(p.when && { inMeal: whenMatchers(p.when) }), ...(p.scope && { scope: p.scope }), strength: p.strength,
      ...(p.strength === 'prefer' && { cost: p.cost ?? PREFER_COST }),
    }],
    describe: (p, n) => {
      const several = 'all' in p.of && p.of.all.some((m) => isLeaf(m) && m.field === 'id' && Array.isArray(m.value) && m.value.length > 1);
      const when = p.when ? ` when ${describeWhen(p.when, (id) => n.component?.(id) ?? `component #${id}`, n)}` : '';
      return `With ${describeMatcher(p.match, n)}, also ${several ? 'one of ' : ''}${describeMatcher(p.of, n)}${when}${describeScope(p.scope)}${strengthWord(p.strength)}`;
    },
    references: (p) => refsOf(p.match, p.of, ...(p.when ? whenMatchers(p.when) : [])),
  },
  pairs_with: {
    label: 'Only with some main dishes',
    summary: 'Matching dishes only share a meal with a main dish from the chosen categories.',
    // A main dish without a category is outside every list. With no first part known (a rule's level only), nothing is a main dish.
    compile: (p, ctx) => {
      const first = is('part', ctx.firstPart ?? -1);
      return [slotCount(all(p.match, not(first)), p.scope, p.strength, undefined, 0, all(first, not(oneOf('category', p.categories))))];
    },
    describe: (p, n) => {
      const cats = p.categories.map((id) => n.category?.(id) ?? `category #${id}`);
      return `${sentence(describeMatcher(p.match, n))} only with ${cats.join(' or ')} ${firstPartNoun(n)}${describeScope(p.scope)}${strengthWord(p.strength)}`;
    },
    references: (p) => {
      const r = refsOf(p.match);
      r.categories.push(...p.categories);
      return r;
    },
  },
  allowed_days: {
    label: 'Only on certain days',
    summary: 'Matching dishes may only be placed on the chosen days.',
    compile: (p) => [slotCount(all(p.match, not(oneOf('day', p.days))), undefined, p.strength, undefined, 0)],
    describe: (p, n) => sentence(`${describeMatcher(p.match, n)} only${describeScope({ days: p.days })}${strengthWord(p.strength)}`),
    references: (p) => refsOf(p.match),
  },
  avoid_with: {
    label: 'Never together',
    summary: 'Matching dishes never share a meal with the other dishes.',
    // A dish matching both sides is its own trigger, so keep the two sides apart.
    compile: (p) => [slotCount(p.match, p.scope, p.strength, undefined, 0, p.with)],
    describe: (p, n) => `${sentence(describeMatcher(p.match, n))} never with ${describeMatcher(p.with, n)}${describeScope(p.scope)}${strengthWord(p.strength)}`,
    references: (p) => refsOf(p.match, p.with),
  },
  prefer: {
    label: 'Prefer or avoid',
    summary: 'Nudge the planner towards or away from matching components without forbidding anything.',
    compile: (p) => [{ kind: 'prefer', select: p.match, weight: p.direction === 'prefer' ? -p.weight : p.weight, level: 'frequency' }],
    describe: (p, n) => `${p.direction === 'prefer' ? 'Prefer' : 'Avoid'} ${describeMatcher(p.match, n)} (${nearestLevel(p.weight).label.toLowerCase()})`,
    references: (p) => refsOf(p.match),
  },
  skip_meal: {
    label: 'Skip a meal',
    summary: 'The chosen meals are not planned, and no other rule counts them.',
    // Not a limit of no dishes, which every rule asking for one would fight: `skips` takes the meal out of the week.
    compile: (p) => [{ kind: 'count', select: TRUE, groupBy: 'slot', scope: p.scope, bounds: { hardMax: 0 }, skips: true }],
    describe: (p) => `Skip ${mealsNamed(p.scope)}`,
    references: () => refsOf(),
  },
};

/** Templates a dish's own links write; not offered on the Rules page or to the assistant. */
export const OWNED_ONLY_TEMPLATES: TemplateId[] = ['comes_with'];

export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];
/** The templates a person or the assistant may author by hand. */
export const HAND_TEMPLATE_IDS = TEMPLATE_IDS.filter((t) => !OWNED_ONLY_TEMPLATES.includes(t));

/** Rule types grouped by what they do, for the type picker. Every type appears exactly once. */
export const TEMPLATE_GROUPS: { label: string; templates: TemplateId[] }[] = [
  { label: 'Where and when', templates: ['allowed_meals', 'allowed_days', 'only_allow', 'skip_meal'] },
  { label: 'Keep out', templates: ['exclude', 'skip_when', 'avoid_with'] },
  { label: 'Pair and require', templates: ['require', 'require_with', 'pairs_with'] },
  { label: 'Count and spread', templates: ['limit', 'no_repeat'] },
  { label: 'Preference', templates: ['prefer'] },
];

export function compileSpec(spec: RuleSpec, ctx: CompileContext = {}): ConstraintBody[] {
  const bodies = (TEMPLATES[spec.template] as RuleTemplate<RuleSpec['params']>).compile(spec.params, ctx);
  const cost = 'cost' in spec.params ? spec.params.cost : undefined;
  if (cost === undefined) return bodies;
  return bodies.map((b) => (b.kind === 'count' && b.costs ? { ...b, costs: { min: cost, max: cost } } : b));
}
export function describeSpec(spec: RuleSpec, names: Names = {}): string {
  return (TEMPLATES[spec.template] as RuleTemplate<RuleSpec['params']>).describe(spec.params, names);
}
export function specReferences(spec: RuleSpec): Refs {
  return (TEMPLATES[spec.template] as RuleTemplate<RuleSpec['params']>).references(spec.params);
}
