import { exclusionRule, mealRule } from '@/rules';
import { is, type PartSlot } from '@/planner';
import { everyOtherMealWith, firstInPart, idsOf, lockedMealKept } from '../expect';
import { caseLink, TEST_LIBRARY } from '../library';
import type { CaseLibrary, CaseRule, CaseWeeks, PlanExpectation, RuleCase } from '../types';
import { CURRY_AT_EVERY_MEAL } from './days-meals';

const isMondayBreakfast = (s: PartSlot) => s.day === 'monday' && s.meal_slot === 'breakfast';
const mondayBreakfast = (wk: PartSlot[]) => wk.find(isMondayBreakfast);
const id = (lib: CaseLibrary, name: string) => lib.dish(name).id;

/** Monday breakfast holds every one of `names` in every week. */
const mondayBreakfastHolds = (...names: string[]): PlanExpectation => {
  const holds = (w: CaseWeeks, wk: PartSlot[]) => {
    const s = mondayBreakfast(wk);
    return !!s && names.every((n) => idsOf(s).includes(id(w.lib, n)));
  };
  return {
    says: `Monday breakfast holds ${names.join(' and ')} in every week`,
    check: (w) => {
      const k = w.parts.filter((wk) => holds(w, wk)).length;
      return { pass: k === w.parts.length, got: `${k} of ${w.parts.length}` };
    },
    failingSeed: (w) => {
      const i = w.parts.findIndex((wk) => !holds(w, wk));
      return i < 0 ? undefined : i;
    },
    highlights: isMondayBreakfast,
  };
};

/** Monday breakfast's base is `name` in every week. */
const mondayBreakfastBaseIs = (name: string): PlanExpectation => {
  const ok = (w: CaseWeeks, wk: PartSlot[]) => {
    const s = mondayBreakfast(wk);
    return !!s && firstInPart(s, w.lib, 'Base') === id(w.lib, name);
  };
  return {
    says: `Monday breakfast's base is ${name} in every week`,
    check: (w) => {
      const k = w.parts.filter((wk) => ok(w, wk)).length;
      return { pass: k === w.parts.length, got: `${k} of ${w.parts.length}` };
    },
    failingSeed: (w) => {
      const i = w.parts.findIndex((wk) => !ok(w, wk));
      return i < 0 ? undefined : i;
    },
    highlights: isMondayBreakfast,
  };
};

/**
 * Monday breakfast's base is `name` in at most 2 more weeks than with the same rules and no lock: a lock that
 * pulled the meal toward that base would put it there in every week.
 */
const mondayBreakfastNotPulledTo = (name: string): PlanExpectation => {
  const weeksWith = (w: CaseWeeks) => w.parts.filter((wk) => {
    const s = mondayBreakfast(wk);
    return !!s && firstInPart(s, w.lib, 'Base') === id(w.lib, name);
  }).length;
  return {
    says: `Monday breakfast's base is ${name} in at most 2 more weeks than with no lock`,
    check: (w, ctx) => {
      const k = weeksWith(w);
      const u = weeksWith(ctx.unlocked?.() ?? w);
      return { pass: k <= u + 2, got: `${k} of ${w.parts.length} weeks (${u} with no lock)` };
    },
    highlights: isMondayBreakfast,
  };
};

/** Monday breakfast never has `name`. */
const mondayBreakfastNever = (name: string): PlanExpectation => {
  const has = (w: CaseWeeks, wk: PartSlot[]) => {
    const s = mondayBreakfast(wk);
    return !!s && idsOf(s).includes(id(w.lib, name));
  };
  return {
    says: `Monday breakfast never has ${name}`,
    check: (w) => {
      const k = w.parts.filter((wk) => has(w, wk)).length;
      return { pass: k === 0, got: `${k} of ${w.parts.length} weeks` };
    },
    failingSeed: (w) => {
      const i = w.parts.findIndex((wk) => has(w, wk));
      return i < 0 ? undefined : i;
    },
    highlights: isMondayBreakfast,
  };
};

/** Monday breakfast has `name` in no more weeks than with the same pins and no case rules. */
const mondayBreakfastNoMoreThanBaseline = (name: string): PlanExpectation => {
  const weeksWith = (w: CaseWeeks) => w.parts.filter((wk) => {
    const s = mondayBreakfast(wk);
    return !!s && idsOf(s).includes(id(w.lib, name));
  }).length;
  return {
    says: `Monday breakfast has ${name} in no more weeks than without the link`,
    check: (w, ctx) => {
      const k = weeksWith(w);
      const b = weeksWith(ctx.baseline());
      return { pass: k <= b, got: `${k} of ${w.parts.length} weeks (${b} without the link)` };
    },
    highlights: isMondayBreakfast,
  };
};

const papadLocked = () => ({ 'monday-breakfast': { [TEST_LIBRARY.partId('Extras')]: [TEST_LIBRARY.dish('Papad').id] } });
const avoidSambarStrongly = (lib: CaseLibrary): CaseRule => ({
  name: 'Avoid Sambar',
  spec: { template: 'prefer', params: { match: is('id', id(lib, 'Sambar')), direction: 'avoid', weight: 4 } },
});

export const LOCK_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'lock-beats-pairing',
    group: 'Locks and picks',
    name: 'A lock beats a pairing',
    why: 'A meal the user locked keeps its own curry even when an Always pairing would put a different one there.',
    rules: (lib) => [caseLink(lib.dish('Sambar'), { mode: 'serve', to: 'base', values: [lib.dish('Pongal').id] })],
    pins: { 'monday-breakfast': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Pongal').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Dal').id] } },
    expect: [lockedMealKept('monday-breakfast', 'curry', 'Dal'), everyOtherMealWith('Pongal', ['Sambar'], 'monday-breakfast')],
  },
  {
    kind: 'plan',
    id: 'lock-picks-never-auto-dish',
    group: 'Locks and picks',
    name: 'A lock can place a never-auto dish',
    why: 'A dish never planned automatically can still be put in a meal by hand, and the plan keeps it there.',
    rules: (lib) => [exclusionRule(lib.dish('Chole'))],
    pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Chole').id] } },
    expect: [lockedMealKept('monday-lunch', 'curry', 'Chole')],
  },
  {
    kind: 'plan',
    id: 'locked-side-pulls-to-a-conditional-base',
    group: 'Locks and picks',
    name: 'A locked Papad pulls its meal to Rice, which brings it when the curry is Sambar',
    why: 'Rice comes with Papad when the curry is Sambar, no other base brings Papad, and Papad is locked into Monday breakfast with the base left free. The meal should be pulled toward the base that brings the locked side: Monday breakfast\'s base is Rice in every week. The bug: the pull from a locked side charged a Rice meal whose curry was not Sambar and charged no other base, so the cheapest way out was a base with no link, and the meal left Rice.',
    rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [id(lib, 'Papad')], when: { curry: [id(lib, 'Sambar')] } })],
    pins: papadLocked(),
    expect: [mondayBreakfastHolds('Papad'), mondayBreakfastBaseIs('Rice')],
  },
  {
    kind: 'plan',
    id: 'locked-side-pulls-to-a-base-that-brings-it',
    group: 'Locks and picks',
    name: 'A locked Papad pulls its meal to Rice, which always comes with it',
    why: 'Rice always comes with Papad, no other base brings Papad, and Papad is locked into Monday breakfast with the base left free. Monday breakfast\'s base is Rice in every week. The bug: a locked side pulled its meal only through a link waiting for a curry or subzi, so a plain "comes with" link did not pull at all, and the meal often had another base.',
    rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [id(lib, 'Papad')] })],
    pins: papadLocked(),
    expect: [mondayBreakfastHolds('Papad'), mondayBreakfastBaseIs('Rice')],
  },
  {
    kind: 'plan',
    id: 'locked-side-no-link-brings-it',
    group: 'Locks and picks',
    name: 'A locked Papad that no dish brings does not move its base',
    why: 'Rice always comes with Pickle and no dish brings Papad; Papad is locked into Monday breakfast with the base left free. A lock pulls its meal only toward a base that brings the locked dish, so here nothing pulls: Monday breakfast\'s base is Rice in at most 2 more weeks than with the same rules and no lock. Guards the pull from a locked side against charging a base for a link that does not bring the locked dish.',
    rules: () => [],
    given: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [id(lib, 'Pickle')] })],
    pins: papadLocked(),
    expect: [mondayBreakfastHolds('Papad'), mondayBreakfastNotPulledTo('Rice')],
  },
  {
    kind: 'plan',
    id: 'locked-side-base-already-brings-it',
    group: 'Locks and picks',
    name: 'A locked Papad its locked base already brings pulls nothing',
    why: 'Rice always comes with Papad, Pongal comes with Papad when the curry is Sambar, Sambar is strongly avoided and every meal has a curry. Monday breakfast is locked to Rice and Papad: its base already brings the locked side, so the lock pulls nothing, and Monday breakfast never has Sambar. Guards the pull from a locked side against charging a meal for another base\'s link that waits for a curry.',
    rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [id(lib, 'Papad')] })],
    given: (lib) => [
      caseLink(lib.dish('Pongal'), { mode: 'comes', to: 'extra', values: [id(lib, 'Papad')], when: { curry: [id(lib, 'Sambar')] } }),
      avoidSambarStrongly(lib),
      CURRY_AT_EVERY_MEAL,
    ],
    pins: { 'monday-breakfast': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Extras')]: [TEST_LIBRARY.dish('Papad').id] } },
    expect: [mondayBreakfastHolds('Rice', 'Papad'), mondayBreakfastNever('Sambar')],
  },
  {
    kind: 'plan',
    id: 'locked-side-base-not-allowed-at-the-meal',
    group: 'Locks and picks',
    name: 'A locked Papad whose only base is not allowed at the meal does not pull the curry',
    why: 'Rice comes with Papad when the curry is Sambar, Rice is only for lunch and dinner, Sambar is strongly avoided and every meal has a curry; Papad is locked into Monday breakfast with the base left free. No base allowed at breakfast brings Papad, so the lock should not pull the meal toward Sambar: Monday breakfast has Sambar in no more weeks than without the link. Guards the pull from a locked side against charging a meal with a base that does not bring the locked dish less when it holds the curry the link waits for.',
    rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [id(lib, 'Papad')], when: { curry: [id(lib, 'Sambar')] } })],
    given: (lib) => [mealRule(lib.dish('Rice'), ['lunch', 'dinner']), avoidSambarStrongly(lib), CURRY_AT_EVERY_MEAL],
    pins: papadLocked(),
    expect: [mondayBreakfastHolds('Papad'), mondayBreakfastNoMoreThanBaseline('Sambar')],
  },
];
