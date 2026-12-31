// High-level entry: library + parts + constraints -> best plan found, its score and explanations.
import { builtinConstraints } from './builtins';
import { ConstraintSchema, type Constraint } from './constraints';
import { matcherFields, type Matcher } from './matcher';
import { cappedPart, compileModel, skippedSlots, type CompiledModel, type Justification, type Score } from './scorer';
import { solve, type SolveOptions, type SolveResult } from './solver';
import { DAYS, MEALS, SLOT_COUNT, emptyPlan, slotIndex, slotDay, slotMeal, type ComponentLike, type LeftoverDishes, type MealChoices, type PartSlot, type Pins, type PlannerPart, type PlanState } from './types';

/** What a week's meals were decided to be, beyond their dishes: skipped (by a rule or the caller) or planned against a rule. */
type MealMark = Pick<PartSlot, 'skipped' | 'skippedBy' | 'unskipped'>;

/** Meals in day order, then meal order, every part present. Meals without a first-part dish are omitted, unless skipped. */
export function toPartSlots(p: PlanState, parts: readonly PlannerPart[], marks: ReadonlyMap<number, MealMark> = new Map()): PartSlot[] {
  const out: PartSlot[] = [];
  for (const day of DAYS) {
    for (const meal of MEALS) {
      const s = p[slotIndex(day, meal)];
      const mark = marks.get(slotIndex(day, meal));
      if (!s.parts[0].length && !mark?.skipped) continue;
      const byId: Record<number, number[]> = {};
      parts.forEach((part, k) => { byId[part.id] = [...s.parts[k]]; });
      out.push({ day, meal_slot: meal, parts: byId, ...mark });
    }
  }
  return out;
}

/** The solver's week for `slots`; a part a slot does not name is empty. */
export function fromPartSlots(slots: readonly PartSlot[], parts: readonly PlannerPart[]): PlanState {
  const p = emptyPlan(parts.length);
  for (const s of slots) p[slotIndex(s.day, s.meal_slot)] = { parts: parts.map((part) => [...(s.parts[part.id] ?? [])]) };
  return p;
}

export class InvalidConstraintError extends Error {
  constructor(readonly constraintId: string, readonly issues: string[]) {
    super(`invalid constraint "${constraintId}": ${issues.join('; ')}`);
    this.name = 'InvalidConstraintError';
  }
}

export interface ModelInput {
  library: readonly ComponentLike[];
  /** The meal's parts, in order. The first part holds exactly one dish. */
  parts: readonly PlannerPart[];
  /** Constraints compiled from stored rules. The meal-structure built-ins are added automatically. */
  constraints?: readonly Constraint[];
  /** Meals decided by the caller, whatever the rules say of them. */
  meals?: MealChoices;
  /** Dishes the caller fixed in a meal as leftovers of an earlier one. It must also pin them there and where they are cooked. */
  leftovers?: LeftoverDishes;
}

const choiceAt = (meals: MealChoices | undefined, i: number) => meals?.[`${slotDay(i)}-${slotMeal(i)}`];

/** Each slot a constraint skips, with the rule that does (the first one). */
function skipsOf(constraints: readonly Constraint[]): Map<number, number | undefined> {
  const out = new Map<number, number | undefined>();
  for (const c of constraints) for (const i of skippedSlots(c) ?? []) if (!out.has(i)) out.set(i, c.ruleId);
  return out;
}

/** The mark of every meal the rules or the caller decided. */
function marksOf(input: ModelInput): Map<number, MealMark> {
  const byRule = skipsOf(input.constraints ?? []);
  const out = new Map<number, MealMark>();
  for (let i = 0; i < SLOT_COUNT; i++) {
    const choice = choiceAt(input.meals, i);
    if (choice === 'skip') out.set(i, { skipped: true });
    else if (byRule.has(i)) {
      const ruleId = byRule.get(i);
      out.set(i, choice === 'plan' ? { unskipped: true } : { skipped: true, ...(ruleId !== undefined && { skippedBy: ruleId }) });
    }
  }
  return out;
}

/** Every matcher of a constraint. */
const matchersOf = (c: Constraint): Matcher[] =>
  c.kind === 'pair' ? [c.when, c.of, ...(c.inMeal ?? [])] : c.kind === 'count' && c.when ? [c.select, c.when.exists] : [c.select];

/**
 * Validate and compile. Throws InvalidConstraintError for malformed or duplicate constraints, for one that
 * still names the stored-rule field `role` (rules reach the planner rewritten to parts; one the rewrite missed
 * would silently match nothing), and for a non-built-in one naming `slot_part`.
 */
export function buildModel(input: ModelInput): CompiledModel {
  if (!input.parts.length) throw new Error('a meal needs at least one part');
  const own = input.constraints ?? [];
  const capped = new Set(own.flatMap((c) => (c.kind === 'count' ? (cappedPart(c) ?? []) : [])));
  const constraints = [...builtinConstraints(input.parts, capped), ...own];
  const seen = new Set<string>();
  for (const c of constraints) {
    const parsed = ConstraintSchema.safeParse(c);
    if (!parsed.success) {
      throw new InvalidConstraintError(c.id, parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
    }
    const fields = matchersOf(c).map((mt) => matcherFields(mt));
    if (fields.some((f) => f.has('role'))) {
      throw new InvalidConstraintError(c.id, ['the field "role" is not planned; name the part with "part"']);
    }
    // Where a dish is placed is the planner's own business: only the meal's structure reads it.
    if (c.origin !== 'builtin' && fields.some((f) => f.has('slot_part'))) {
      throw new InvalidConstraintError(c.id, ['the field "slot_part" is for built-in constraints only; name the part with "part"']);
    }
    if (seen.has(c.id)) throw new InvalidConstraintError(c.id, ['duplicate constraint id']);
    seen.add(c.id);
  }
  // A skip rule decides which meals there are; it is not scored, so a meal planned against it is planned in full.
  const closed = new Set([...marksOf(input)].flatMap(([i, mark]) => (mark.skipped ? [i] : [])));
  const leftovers = new Map<number, ReadonlySet<number>>();
  for (let i = 0; i < SLOT_COUNT; i++) {
    const ids = input.leftovers?.[`${slotDay(i)}-${slotMeal(i)}`];
    if (ids?.length) leftovers.set(i, new Set(ids));
  }
  return compileModel(input.library, constraints.filter((c) => !skippedSlots(c)), input.parts, closed, leftovers);
}

export interface PlanResult {
  slots: PartSlot[];
  score: Score;
  /** Every hard and soft violation in the returned plan. Empty hard list = all hard rules hold. */
  justifications: Justification[];
  stats: SolveResult['stats'];
}

export function planWeek(input: ModelInput, opts: SolveOptions & { pins?: Pins } = {}): PlanResult {
  // A pinned dish wins over a skip rule: its meal is planned around it.
  const locked: MealChoices = Object.fromEntries(Object.entries(opts.pins ?? {})
    .filter(([, parts]) => Object.values(parts ?? {}).some((ids) => ids.length > 0)).map(([key]) => [key, 'plan']));
  const model = { ...input, meals: { ...locked, ...input.meals } };
  const r = solve(buildModel(model), opts);
  const { justifications, ...score } = r.score;
  const marks = marksOf(model);
  // Only the caller's own choice is marked: a meal kept by a lock follows the rule again once unlocked.
  for (const [i, mark] of marks) if (mark.unskipped && choiceAt(input.meals, i) !== 'plan') marks.delete(i);
  return { slots: toPartSlots(r.plan, input.parts, marks), score, justifications, stats: r.stats };
}
