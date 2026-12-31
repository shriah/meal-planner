import { all, DAYS, is, type WeekPartPins } from '@/planner';
import { everyPicked, firstInPart, idsOf, noHardProblems, type Pick } from '../expect';
import { CASE_PART_ID, TEST_LIBRARY } from '../library';
import type { CaseRule, PlanExpectation, RuleCase } from '../types';

const SAMBAR = TEST_LIBRARY.dish('Sambar').id;
const has = (dish: string): Pick => (s, lib) => idsOf(s).includes(lib.dish(dish).id);
/** Sambar cooked for Tuesday lunch and eaten again on Wednesday lunch. */
const SAMBAR_TWICE: WeekPartPins = { 'tuesday-lunch': { [CASE_PART_ID.curry]: [SAMBAR] }, 'wednesday-lunch': { [CASE_PART_ID.curry]: [SAMBAR] } };
const SAMBAR_AGAIN = { 'wednesday-lunch': [SAMBAR] };
const isWednesdayLunch: Pick = (s) => s.day === 'wednesday' && s.meal_slot === 'lunch';
const perWeek = (name: string, bounds: { min?: number; max?: number }): CaseRule =>
  ({ name, spec: { template: 'limit', params: { match: is('id', SAMBAR), per: 'week', ...bounds, strength: 'must' } } });
/** The hard problems of every week are the leftover's meal breaking a rule, once a week. */
const onlyBrokenByLeftover = (says: string): PlanExpectation => ({
  says,
  check: (w) => {
    const found = w.hard.map((js) => js.map((j) => `${j.group.day ?? 'week'}${j.group.meal ? ` ${j.group.meal}` : ''}`).join(', '));
    return { pass: found.every((f) => f.startsWith('wednesday') && !f.includes(',')), got: [...new Set(found)].map((f) => f || 'none').join(' / ') };
  },
});

/** A dish cooked once and eaten twice. */
const LEFTOVER_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'leftover-is-not-a-repeat',
    group: 'Variety',
    name: 'A leftover is not a repeat',
    why: 'Sambar is cooked for Tuesday lunch and eaten again on Wednesday lunch, though no curry may come twice in a week. It is made once, so neither that rule nor the spacing and variety defaults are broken. The rule still holds for everything else: no third Sambar is planned.',
    pins: SAMBAR_TWICE,
    leftovers: SAMBAR_AGAIN,
    rules: () => [],
    given: (lib) => [{ name: 'No curry twice', spec: { template: 'no_repeat', params: { match: is('part', lib.partId('Curry')), within: 'week', strength: 'must' } } }],
    expect: [
      noHardProblems(),
      {
        says: 'No preference about repeating is reported for Sambar',
        check: (w) => {
          const n = w.soft.flat().filter((j) => j.group.componentId === SAMBAR).length;
          return { pass: n === 0, got: `${n} reported` };
        },
      },
      {
        says: 'Sambar is in exactly two meals of every week',
        check: (w) => {
          const counts = w.parts.map((week) => week.filter((s) => idsOf(s).includes(SAMBAR)).length);
          return { pass: counts.every((n) => n === 2), got: counts.join(', ') };
        },
        highlights: has('Sambar'),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'leftover-is-eaten-but-not-made',
    group: 'Variety',
    name: 'A leftover meets a minimum and uses up no maximum',
    why: 'Sambar is wanted exactly twice a week and is locked into Tuesday and Friday lunch, with leftovers on Wednesday. Eaten three times but made twice, it is within the maximum. A second rule wants Sambar at three meals or more, which the leftover meets, being eaten like any dish.',
    pins: { ...SAMBAR_TWICE, 'friday-lunch': { [CASE_PART_ID.curry]: [SAMBAR] } },
    leftovers: SAMBAR_AGAIN,
    rules: () => [],
    given: () => [perWeek('Sambar twice a week', { min: 2, max: 2 }), perWeek('Sambar at three meals', { min: 3 })],
    expect: [noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'leftover-brings-its-sides',
    group: 'Variety',
    name: 'A meal of leftovers is still a meal',
    why: 'Rules about what one meal holds see a leftover as any dish: Sambar always comes with Papad, so Wednesday lunch has Papad too, though Sambar was cooked the day before and may come only once a week.',
    pins: SAMBAR_TWICE,
    leftovers: SAMBAR_AGAIN,
    rules: (lib) => [{ name: 'Sambar comes with Papad', spec: { template: 'comes_with', params: { match: is('id', SAMBAR), of: all(is('part', CASE_PART_ID.extra), is('id', lib.dish('Papad').id)), strength: 'must' } } }],
    given: () => [perWeek('Sambar once a week', { max: 1 })],
    expect: [everyPicked('Wednesday lunch has Sambar and Papad', isWednesdayLunch, (s, lib) => has('Sambar')(s, lib) && has('Papad')(s, lib)), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'leftover-still-excluded',
    group: 'Variety',
    name: 'A leftover of something not eaten that day is reported',
    why: 'Sambar is never eaten on Wednesdays, and Wednesday lunch has it as a leftover by hand. How often a dish is made leaves leftovers out; what may be eaten does not, so the meal is reported.',
    pins: SAMBAR_TWICE,
    leftovers: SAMBAR_AGAIN,
    rules: () => [{ name: 'No Sambar on Wednesday', spec: { template: 'exclude', params: { match: is('id', SAMBAR), scope: { days: ['wednesday'] }, strength: 'must' } } }],
    expect: [onlyBrokenByLeftover('Only Wednesday lunch is reported')],
  },
  {
    kind: 'plan',
    id: 'leftover-counts-against-none-a-day',
    group: 'Variety',
    name: 'None a day means no leftovers either',
    why: 'The same wish written as a limit, "Sambar: at most 0 per day on Wednesday". It covers a whole day, as a limit on how often a dish is made does, but it allows none at all, so the leftover is reported.',
    pins: SAMBAR_TWICE,
    leftovers: SAMBAR_AGAIN,
    rules: () => [{ name: 'No Sambar on Wednesday', spec: { template: 'limit', params: { match: is('id', SAMBAR), per: 'day', max: 0, scope: { days: ['wednesday'] }, strength: 'must' } } }],
    expect: [onlyBrokenByLeftover('Only Wednesday is reported')],
  },
];

export const VARIETY_CASES: RuleCase[] = [
  ...LEFTOVER_CASES,
  {
    kind: 'plan',
    id: 'variety-no-base-on-consecutive-days',
    group: 'Variety',
    name: 'No base on the next day',
    why: 'The spacing default (no dish on the same or next day) keeps a base from coming back the next day; this checks bases on consecutive days only. It is a soft rule, so it holds when the library has room for it.',
    rules: () => [],
    without: ['spacing'],
    expect: [
      {
        says: 'No base is planned on two consecutive days in any of the 8 weeks',
        check: (w) => {
          let repeats = 0;
          for (const week of w.parts) {
            for (let d = 0; d + 1 < DAYS.length; d++) {
              const today = new Set(week.filter((s) => s.day === DAYS[d]).map((s) => firstInPart(s, w.lib, 'Base')));
              repeats += week.filter((s) => s.day === DAYS[d + 1] && firstInPart(s, w.lib, 'Base') !== undefined && today.has(firstInPart(s, w.lib, 'Base'))).length;
            }
          }
          return { pass: repeats === 0, got: `${repeats === 1 ? '1 meal repeats' : `${repeats} meals repeat`} the previous day's base` };
        },
      },
    ],
  },
];
