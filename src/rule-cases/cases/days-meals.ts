import { is } from '@/planner';
import { exclusionRule, mealRule } from '@/rules';
import { everyPicked, neverAt, noHardProblems, partDishes, plannedAtLeast, plannedBetween, ruleIssueNamed, skippedExactly } from '../expect';
import { CASE_PART_ID, TEST_LIBRARY } from '../library';
import type { CaseLibrary, CaseRule, RuleCase } from '../types';

export const CURRY_AT_EVERY_MEAL: CaseRule = {
  name: 'A curry at every meal',
  spec: { template: 'require', params: { match: is('componentType', 'curry'), min: 1, strength: 'must' } },
};

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;
const isWeekday = (day: string) => (WEEKDAYS as readonly string[]).includes(day);
const NO_WEEKDAY_BREAKFAST: CaseRule = { name: 'No breakfast on weekdays', spec: { template: 'skip_meal', params: { scope: { days: [...WEEKDAYS], meals: ['breakfast'] } } } };
const daily = (lib: CaseLibrary, name: string, meals?: ('breakfast' | 'lunch' | 'dinner')[]): CaseRule => ({
  name: `${name} every day`,
  spec: { template: 'limit', params: { match: is('id', lib.dish(name).id), per: 'day', min: 1, ...(meals && { scope: { meals } }), strength: 'must' } },
});

/** Skipped meals: every week by a rule, once by hand, and what other rules make of them. */
const SKIPPED_MEAL_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'no-breakfast-on-weekdays',
    group: 'Days and meals',
    name: 'No breakfast on weekdays',
    why: 'Wishes about meals nobody eats at home could not be said: every meal was planned, and leaving one out broke "each meal needs one base" and every rule asking for a dish there. A skipped meal is not part of the week: it holds nothing, and neither the curry every meal must have, nor Idli every breakfast, nor Curd every day at breakfast is reported for it. The other sixteen meals are planned as usual.',
    rules: () => [NO_WEEKDAY_BREAKFAST],
    given: (lib) => [
      CURRY_AT_EVERY_MEAL,
      { name: 'Idli at every breakfast', spec: { template: 'require', params: { match: is('id', lib.dish('Idli').id), min: 1, scope: { meals: ['breakfast'] }, strength: 'must' } } },
      daily(lib, 'Curd', ['breakfast']),
    ],
    expect: [
      skippedExactly('Weekday breakfasts are skipped and every other meal is planned', (s) => s.meal_slot === 'breakfast' && isWeekday(s.day)),
      everyPicked('Every weekend breakfast has Idli and Curd', (s) => s.meal_slot === 'breakfast' && !s.skipped, (s, lib) =>
        partDishes(s, CASE_PART_ID.base).includes(lib.dish('Idli').id) && partDishes(s, CASE_PART_ID.extra).includes(lib.dish('Curd').id)),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'skipped-day-owes-nothing',
    group: 'Days and meals',
    name: 'A day with every meal skipped owes nothing to a daily rule',
    why: 'Sundays are eaten out, and Rice is wanted every day. With all three meals of Sunday skipped, no meal could hold the Rice, so the daily rule asks nothing of Sunday and still holds on the other six days.',
    rules: () => [{ name: 'Sundays out', spec: { template: 'skip_meal', params: { scope: { days: ['sunday'] } } } }],
    given: (lib) => [daily(lib, 'Rice')],
    expect: [
      skippedExactly('Sunday is skipped and every other day is planned', (s) => s.day === 'sunday'),
      plannedAtLeast('Rice', 6),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'one-meal-skipped-by-hand',
    group: 'Days and meals',
    name: 'One dinner skipped for this week',
    why: 'Saturday dinner is skipped on the plan board, with no rule about it. A rule asks for Dal at that dinner. The meal stays empty and the rule is not reported, since the only meal it could be met in is not planned.',
    meals: { 'saturday-dinner': 'skip' },
    rules: () => [],
    given: (lib) => [{ name: 'Dal on Saturday dinner', spec: { template: 'limit', params: { match: is('id', lib.dish('Dal').id), per: 'week', min: 1, scope: { days: ['saturday'], meals: ['dinner'] }, strength: 'must' } } }],
    expect: [
      skippedExactly('Only Saturday dinner is skipped', (s) => s.day === 'saturday' && s.meal_slot === 'dinner'),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'skip-rule-gives-way-by-hand',
    group: 'Locks and picks',
    name: 'A locked dish, or a meal planned by hand, wins over a skip rule',
    why: 'Weekday breakfasts are skipped by a rule, Idli is locked into Monday breakfast, and Tuesday breakfast was planned by hand after all. Both are planned in full, with the curry every meal must have: the skip rule leaves these meals alone rather than counting each dish in them against itself, which would leave them with a base and nothing else.',
    rules: () => [NO_WEEKDAY_BREAKFAST],
    given: () => [CURRY_AT_EVERY_MEAL],
    pins: { 'monday-breakfast': { [CASE_PART_ID.base]: [TEST_LIBRARY.dish('Idli').id] } },
    meals: { 'tuesday-breakfast': 'plan' },
    expect: [
      skippedExactly('Breakfast is skipped from Wednesday to Friday only', (s) => s.meal_slot === 'breakfast' && ['wednesday', 'thursday', 'friday'].includes(s.day)),
      everyPicked('Monday breakfast has Idli and a curry', (s) => s.day === 'monday' && s.meal_slot === 'breakfast', (s, lib) =>
        partDishes(s, CASE_PART_ID.base).includes(lib.dish('Idli').id) && partDishes(s, CASE_PART_ID.curry).length === 1),
      noHardProblems(),
    ],
  },
];

export const DAYS_MEALS_CASES: RuleCase[] = [
  ...SKIPPED_MEAL_CASES,
  {
    kind: 'plan',
    id: 'meals-lunch-only-dish',
    group: 'Days and meals',
    name: 'Lunch-only dish',
    why: 'A dish limited to lunch is never planned at breakfast or dinner, and is still planned when a rule asks for a curry at every meal. Without the lunch-only rule Dal would turn up at breakfast and dinner.',
    rules: (lib) => [mealRule(lib.dish('Dal'), ['lunch'])],
    given: () => [CURRY_AT_EVERY_MEAL],
    expect: [neverAt('Dal', { meals: ['breakfast', 'dinner'] }), plannedAtLeast('Dal', 1)],
  },
  {
    kind: 'plan',
    id: 'meals-never-auto-dish',
    group: 'Days and meals',
    name: 'Never-auto dish',
    why: 'A dish set to never be planned automatically stays out of every generated week, even when a rule asks for a curry at every meal.',
    rules: (lib) => [exclusionRule(lib.dish('Chole'))],
    given: () => [CURRY_AT_EVERY_MEAL],
    expect: [plannedBetween('Chole', 0, 0)],
  },
  {
    kind: 'plan',
    id: 'meals-rule-on-old-dish-field-is-named',
    group: 'Days and meals',
    name: 'A rule left on an old dish field is named, not planned',
    why: 'A stored Always rule asking for a veg dish at every lunch still matches on the old dietary_tags field (one v27 could not rewrite). Dishes no longer have that field (v28), so planned as stored it would match nothing and break every lunch, or, read as "not veg", stop binding without a word. It is skipped and named as a rule issue instead, and the week is planned as if it were absent.',
    rules: () => [{
      name: 'A veg dish at every lunch',
      spec: { template: 'require', params: { match: { field: 'dietary_tags', op: 'has', value: 'veg' }, min: 1, scope: { meals: ['lunch'] }, strength: 'must' } },
    }],
    issues: ['matches on the old "Dietary" field, which dishes no longer have'],
    expect: [
      // A skipped rule plans as if absent, so only the named issue fails this case without its subject.
      ruleIssueNamed('matches on the old "Dietary" field, which dishes no longer have'),
      noHardProblems(),
    ],
  },
];
