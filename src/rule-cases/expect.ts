// Expectation helpers: each is a sentence with a check over the planned weeks.
import type { Day, Meal, PartSlot } from '@/planner';
import type { CaseLibrary, CaseWeeks, PlanExpectation } from './types';

/** Every dish of a meal, whichever part holds it. */
export const idsOf = (s: PartSlot): number[] => Object.values(s.parts).flat();
const slotsOf = (w: CaseWeeks): PartSlot[] => w.parts.flat();
const countOf = (w: CaseWeeks, dishId: number): number => slotsOf(w).filter((s) => idsOf(s).includes(dishId)).length;
const times = (n: number) => (n === 1 ? '1 time' : `${n} times`);
export const mealCount = (n: number) => (n === 1 ? '1 meal' : `${n} meals`);
const list = (xs: string[], word = 'and') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The first week (index) in which `bad` holds, for the report's sample week. */
const firstWeek = (w: CaseWeeks, bad: (week: PartSlot[], i: number) => boolean): number | undefined => {
  const i = w.parts.findIndex(bad);
  return i < 0 ? undefined : i;
};

/** The dish ids a part-keyed meal holds in a part (none when the part is empty). */
export const partDishes = (slot: PartSlot, partId: number): number[] => slot.parts[partId] ?? [];

/** The first dish of a converted part by name (`'Base'`, `'Curry'`, `'Subzi'`, `'Extras'`), none when the part is empty. */
export const firstInPart = (slot: PartSlot, lib: CaseLibrary, name: 'Base' | 'Curry' | 'Subzi' | 'Extras'): number | undefined =>
  partDishes(slot, lib.partId(name))[0];

/**
 * Over the meals of a library with its own parts: some meals match `where`, and every one of them also matches `then`.
 */
export const everyPartMeal = (says: string, where: (s: PartSlot) => boolean, then: (s: PartSlot) => boolean): PlanExpectation => {
  return {
    says,
    check: (w) => {
      const meals = w.parts.flat().filter(where);
      const k = meals.filter(then).length;
      return { pass: meals.length > 0 && k === meals.length, got: `${k} of ${meals.length}` };
    },
    failingSeed: (w) => {
      const i = w.parts.findIndex((wk) => wk.some((s) => where(s) && !then(s)));
      return i < 0 ? undefined : i;
    },
  };
};

/** The planner named a rule it left out: `text` appears in the rule's name or message. */
export const ruleIssueNamed = (text: string): PlanExpectation => ({
  says: `A rule left out of the plan is named: ${text}`,
  check: (w) => {
    const names = (w.issues ?? []).map((i) => `${i.name}: ${i.message}`);
    return { pass: names.some((n) => n.includes(text)), got: names.length ? names.join('; ') : 'no rule issue' };
  },
});

/** Every meal of a library with its own parts holds all these dish ids in the part. */
export const everyMealHasInPart = (partId: number, ids: number[], partName = `part ${partId}`): PlanExpectation => {
  const lacks = (s: PartSlot) => !ids.every((id) => partDishes(s, partId).includes(id));
  return {
    says: `Every meal has ${ids.length === 1 ? 'dish' : 'dishes'} ${list(ids.map(String))} in ${partName}`,
    check: (w) => {
      const meals = w.parts.flat();
      const k = meals.filter((s) => !lacks(s)).length;
      return { pass: meals.length > 0 && k === meals.length, got: `${k} of ${meals.length}` };
    },
    failingSeed: (w) => {
      const i = w.parts.findIndex((wk) => wk.some(lacks));
      return i < 0 ? undefined : i;
    },
  };
};

export const plannedAtLeast = (dish: string, n: number): PlanExpectation => ({
  says: `${dish} is planned at least ${times(n)} over the 8 weeks`,
  check: (w) => {
    const got = countOf(w, w.lib.dish(dish).id);
    return { pass: got >= n, got: times(got) };
  },
});

export const plannedBetween = (dish: string, min: number, max: number): PlanExpectation => ({
  says: `${dish} is planned between ${min} and ${max} times over the 8 weeks`,
  check: (w) => {
    const got = countOf(w, w.lib.dish(dish).id);
    return { pass: got >= min && got <= max, got: times(got) };
  },
  highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id),
});

export const everyMealWith = (dish: string, alsoHas: string[]): PlanExpectation => ({
  says: `Every ${dish} meal has ${list(alsoHas)}`,
  check: (w) => {
    const id = w.lib.dish(dish).id;
    const need = alsoHas.map((n) => w.lib.dish(n).id);
    const meals = slotsOf(w).filter((s) => idsOf(s).includes(id));
    const k = meals.filter((s) => need.every((n) => idsOf(s).includes(n))).length;
    return { pass: meals.length > 0 && k === meals.length, got: `${k} of ${meals.length}` };
  },
  failingSeed: (w) => {
    const id = w.lib.dish(dish).id;
    const need = alsoHas.map((n) => w.lib.dish(n).id);
    return firstWeek(w, (wk) => wk.some((s) => idsOf(s).includes(id) && !need.every((n) => idsOf(s).includes(n))));
  },
  highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id),
});

/** Some meal of the dish at one of these meals has the others: the pairing reaches beyond the side's own meals. */
export const someMealWith = (dish: string, alsoHas: string[], at: Meal[]): PlanExpectation => ({
  says: `Some ${dish} meal at ${list(at, 'or')} has ${list(alsoHas)}`,
  check: (w) => {
    const id = w.lib.dish(dish).id;
    const need = alsoHas.map((n) => w.lib.dish(n).id);
    const found = slotsOf(w).filter((s) => at.includes(s.meal_slot) && idsOf(s).includes(id));
    const k = found.filter((s) => need.every((n) => idsOf(s).includes(n))).length;
    return { pass: k > 0, got: `${k} of ${found.length} ${dish} ${at.join(' and ')} meals` };
  },
  highlights: (slot, lib) => at.includes(slot.meal_slot) && idsOf(slot).includes(lib.dish(dish).id),
});

/** Every meal of the dish except one locked meal has the others. */
export const everyOtherMealWith = (dish: string, alsoHas: string[], except: `${Day}-${Meal}`): PlanExpectation => {
  const [day, meal] = except.split('-');
  const others = (w: CaseWeeks, wk: PartSlot[]) =>
    wk.filter((s) => idsOf(s).includes(w.lib.dish(dish).id) && !(s.day === day && s.meal_slot === meal));
  const lacks = (w: CaseWeeks, s: PartSlot) => !alsoHas.every((n) => idsOf(s).includes(w.lib.dish(n).id));
  return {
    says: `Every other ${dish} meal (not the locked ${cap(except.replace('-', ' '))}) has ${list(alsoHas)}`,
    check: (w) => {
      const all = w.parts.flatMap((wk) => others(w, wk));
      const k = all.filter((s) => !lacks(w, s)).length;
      return { pass: all.length > 0 && k === all.length, got: `${k} of ${all.length}` };
    },
    failingSeed: (w) => firstWeek(w, (wk) => others(w, wk).some((s) => lacks(w, s))),
    highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id) && !(slot.day === day && slot.meal_slot === meal),
  };
};

/** The dish's Always pairing is left out of the meal because the other dish's pairing already holds the curry. */
export const yieldsTo = (dish: string, holder: string): PlanExpectation => {
  const left = (w: CaseWeeks, wk: number) =>
    w.suppressed[wk].filter((j) => j.label.startsWith(`${dish}:`) && j.suppressed?.heldBy === w.lib.dish(holder).id).length;
  return {
    says: `${dish}'s pairing is reported as left out in favour of ${holder}'s in every week`,
    check: (w) => {
      const k = w.parts.filter((_, i) => left(w, i) > 0).length;
      return { pass: k === w.parts.length, got: `${k} of ${w.parts.length} weeks` };
    },
    failingSeed: (w) => firstWeek(w, (_, i) => left(w, i) === 0),
  };
};

export const neverWith = (dish: string, other: string): PlanExpectation => ({
  says: `${dish} is never planned with ${other}`,
  check: (w) => {
    const a = w.lib.dish(dish).id;
    const b = w.lib.dish(other).id;
    const n = slotsOf(w).filter((s) => idsOf(s).includes(a) && idsOf(s).includes(b)).length;
    return { pass: n === 0, got: mealCount(n) };
  },
  failingSeed: (w) => firstWeek(w, (wk) => wk.some((s) => idsOf(s).includes(w.lib.dish(dish).id) && idsOf(s).includes(w.lib.dish(other).id))),
  highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id) || idsOf(slot).includes(lib.dish(other).id),
});

export const neverAt = (dish: string, where: { meals?: Meal[]; days?: Day[] }): PlanExpectation => {
  if (!where.meals?.length && !where.days?.length) throw new Error('neverAt needs meals or days');
  const at = [where.meals && `at ${list(where.meals, 'or')}`, where.days && `on ${list(where.days, 'or')}`].filter(Boolean).join(' ');
  const hit = (s: PartSlot, id: number) =>
    idsOf(s).includes(id) && (!where.meals || where.meals.includes(s.meal_slot)) && (!where.days || where.days.includes(s.day));
  return {
    says: `${dish} is never planned ${at}`,
    check: (w) => {
      const id = w.lib.dish(dish).id;
      const n = slotsOf(w).filter((s) => hit(s, id)).length;
      return { pass: n === 0, got: mealCount(n) };
    },
    failingSeed: (w) => firstWeek(w, (wk) => wk.some((s) => hit(s, w.lib.dish(dish).id))),
    // The dish wherever it is planned, so the sample week shows what the rule keeps out of the scope.
    highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id),
  };
};

/** Exactly these meals are skipped, in every week: nothing is planned in them, and every other meal is planned. */
export const skippedExactly = (says: string, skipped: (s: PartSlot) => boolean): PlanExpectation => {
  const wrong = (s: PartSlot) => skipped(s) ? !s.skipped || idsOf(s).length > 0 : !!s.skipped || idsOf(s).length === 0;
  return {
    says,
    check: (w) => {
      const n = w.parts.reduce((k, wk) => k + wk.filter(wrong).length + (21 - wk.length), 0);
      return { pass: n === 0, got: n === 0 ? 'every meal as expected' : `${mealCount(n)} not` };
    },
    failingSeed: (w) => firstWeek(w, (wk) => wk.length !== 21 || wk.some(wrong)),
    highlights: skipped,
  };
};

export const noHardProblems = (): PlanExpectation => ({
  says: 'No hard rule is broken',
  check: (w) => {
    const n = w.hard.flat().length;
    return { pass: n === 0, got: n === 0 ? 'none' : `${n} broken` };
  },
  failingSeed: (w) => {
    const i = w.hard.findIndex((h) => h.length > 0);
    return i < 0 ? undefined : i;
  },
});

export const lockedMealKept = (key: `${Day}-${Meal}`, part: 'curry' | 'subzi' | 'base', dish: string): PlanExpectation => {
  const [day, meal] = key.split('-');
  const partName = { base: 'Base', curry: 'Curry', subzi: 'Subzi' }[part] as 'Base' | 'Curry' | 'Subzi';
  const firstIn = (w: CaseWeeks, wk: PartSlot[]) => {
    const slot = wk.find((s) => s.day === day && s.meal_slot === meal);
    return slot && partDishes(slot, w.lib.partId(partName))[0];
  };
  return {
    says: `The locked ${cap(key.replace('-', ' '))} keeps ${dish} as its ${part}`,
    check: (w) => {
      const id = w.lib.dish(dish).id;
      const k = w.parts.filter((wk) => firstIn(w, wk) === id).length;
      return { pass: k === w.parts.length, got: `${k} of ${w.parts.length}` };
    },
    failingSeed: (w) => firstWeek(w, (wk) => firstIn(w, wk) !== w.lib.dish(dish).id),
  };
};

export const nearNoRulesCount = (dish: string): PlanExpectation => ({
  says: `${dish} is planned about as often as without the case's rules`,
  check: (w, ctx) => {
    const id = w.lib.dish(dish).id;
    const total = countOf(w, id);
    const base = countOf(ctx.baseline(), id);
    const pass = base < 4 ? total >= 4 : total >= base / 1.5 && total <= base * 1.5;
    return { pass, got: `${total} (${base} without the rules)` };
  },
});

/** The dish is planned at least about as often as without the case's rules (more often is fine). */
export const notRarerThanNoRules = (dish: string): PlanExpectation => ({
  says: `${dish} is planned at least about as often as without the case's rules`,
  check: (w, ctx) => {
    const id = w.lib.dish(dish).id;
    const total = countOf(w, id);
    const base = countOf(ctx.baseline(), id);
    const pass = base < 4 ? total >= 4 : total >= base / 1.5;
    return { pass, got: `${total} (${base} without the rules)` };
  },
});

/** Every meal of the dish has at least one of these other dishes. */
export const everyMealWithOneOf = (dish: string, oneOf: string[]): PlanExpectation => {
  const lacks = (w: CaseWeeks, s: PartSlot) => !oneOf.some((n) => idsOf(s).includes(w.lib.dish(n).id));
  const mine = (w: CaseWeeks, s: PartSlot) => idsOf(s).includes(w.lib.dish(dish).id);
  return {
    says: `Every ${dish} meal has ${list(oneOf, 'or')}`,
    check: (w) => {
      const meals = slotsOf(w).filter((s) => mine(w, s));
      const k = meals.filter((s) => !lacks(w, s)).length;
      return { pass: meals.length > 0 && k === meals.length, got: `${k} of ${meals.length}` };
    },
    failingSeed: (w) => firstWeek(w, (wk) => wk.some((s) => mine(w, s) && lacks(w, s))),
    highlights: (slot, lib) => idsOf(slot).includes(lib.dish(dish).id),
  };
};

/** Each of the dishes is planned with the partner in at least one meal. */
export const eachPlanned = (names: string[], partner: string): PlanExpectation => ({
  says: `Each of ${list(names)} is planned with ${partner} at least once`,
  check: (w) => {
    const p = w.lib.dish(partner).id;
    const missing = names.filter((n) => {
      const id = w.lib.dish(n).id;
      return !slotsOf(w).some((s) => idsOf(s).includes(id) && idsOf(s).includes(p));
    });
    return { pass: missing.length === 0, got: missing.length === 0 ? 'all of them' : `never with ${partner}: ${list(missing)}` };
  },
  highlights: (slot, lib) => idsOf(slot).includes(lib.dish(partner).id),
});

/** Which meals an expectation looks at. */
export type Pick = (s: PartSlot, lib: CaseLibrary) => boolean;
export const mealsPicked = (w: CaseWeeks, pick: Pick): PartSlot[] => w.parts.flat().filter((s) => pick(s, w.lib));

/** A check over the meals `where` picks: `pass` gets the count that also satisfy `then` and the meals picked. */
const overPicked = (says: string, where: Pick, then: Pick, pass: (k: number, n: number) => boolean): PlanExpectation => ({
  says,
  check: (w) => {
    const meals = mealsPicked(w, where);
    const k = meals.filter((s) => then(s, w.lib)).length;
    return { pass: meals.length > 0 && pass(k, meals.length), got: `${k} of ${meals.length}` };
  },
  highlights: (slot, lib) => where(slot, lib),
});

/** Every meal `where` picks also satisfies `then`; at least one meal is picked. */
export const everyPicked = (says: string, where: Pick, then: Pick): PlanExpectation => overPicked(says, where, then, (k, n) => k === n);
/** No meal `where` picks satisfies `then`; at least one meal is picked, so the check is not empty. */
export const nonePicked = (says: string, where: Pick, then: Pick): PlanExpectation => overPicked(says, where, then, (k) => k === 0);
/** At least `num` of every `den` picked meals satisfy `then`. */
export const mostPicked = (says: string, where: Pick, then: Pick, num: number, den: number): PlanExpectation =>
  overPicked(says, where, then, (k, n) => k * den >= n * num);
/** At least `min` meals are picked. */
export const atLeastPicked = (says: string, where: Pick, min: number): PlanExpectation => ({
  says,
  check: (w) => {
    const n = mealsPicked(w, where).length;
    return { pass: n >= min, got: `${n}` };
  },
  highlights: (slot, lib) => where(slot, lib),
});
/** Some week has more than `over` picked meals. */
export const someWeekPicks = (says: string, where: Pick, over: number): PlanExpectation => ({
  says,
  check: (w) => {
    const counts = w.parts.map((wk) => wk.filter((s) => where(s, w.lib)).length);
    return { pass: counts.some((c) => c > over), got: `weekly counts ${counts.join(', ')}` };
  },
  highlights: (slot, lib) => where(slot, lib),
});
