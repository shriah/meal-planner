// Several dishes of one part in a meal: the part's cap rule was deleted, so a meal may hold two curries or two subzis.
import { is } from '@/planner';
import type { ComponentRecord } from '@/types/component';
import { everyMealWithOneOf, everyPicked, noHardProblems, partDishes, type Pick } from '../expect';
import { CASE_PART_ID, caseCurry, caseLink, caseSubzi } from '../library';
import type { CaseLibrary, CaseRule, RuleCase } from '../types';

const BAINGAN = caseSubzi(900, 'Baingan Bharta');
const FISH_CURRY = caseCurry(901, 'Fish Curry', 'fish');
/** Enough other dishes that one named dish at one named meal is a rare random step, as in the starter library. */
const MANY_SUBZIS: ComponentRecord[] = Array.from({ length: 16 }, (_, i) => caseSubzi(950 + i, `Subzi ${i + 1}`));
const MANY_CURRIES: ComponentRecord[] = Array.from({ length: 26 }, (_, i) => caseCurry(920 + i, `Curry ${i + 1}`, 'vegetable'));

const VEG_CURRIES = ['Dal', 'Chole', 'Sambar'];

const id = (lib: CaseLibrary, name: string) => lib.dish(name).id;
const atLunch = (lib: CaseLibrary, name: string): CaseRule => ({
  name: `${name} at every lunch`,
  spec: { template: 'require', params: { match: is('id', id(lib, name)), min: 1, scope: { meals: ['lunch'] }, strength: 'must' } },
});
const lunch: Pick = (s) => s.meal_slot === 'lunch';

export const UNCAPPED_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'another-subzi-beside-one-the-children-refuse',
    group: 'Pairings',
    name: 'A subzi that comes with another subzi',
    why: 'Wish S39: the children do not eat baingan, so a meal with it holds another subzi too. Meals may hold several subzis, Baingan Bharta is wanted at least twice a week, and it Always comes with one of the other subzis. The bug: the search added a dish of an uncapped part without the dish it comes with when both are of that part, so adding Baingan Bharta met one Always rule and broke another, and it was left out of the week.',
    dishes: [BAINGAN, ...MANY_SUBZIS],
    absent: ['cap:subzi'],
    given: () => [{
      name: 'Baingan at least twice a week',
      spec: { template: 'limit', params: { match: is('id', BAINGAN.id), per: 'week', min: 2, strength: 'must' } },
    }],
    rules: (lib) => [caseLink(BAINGAN, { mode: 'comes', to: 'subzi', values: ['Beans Poriyal', 'Aloo Gobi'].map((n) => id(lib, n)) })],
    expect: [everyMealWithOneOf('Baingan Bharta', ['Beans Poriyal', 'Aloo Gobi']), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'veg-curry-beside-every-non-veg-curry',
    group: 'Pairings',
    name: 'A non-veg curry that comes with a veg curry',
    why: 'Wish S30: one of the household is vegetarian, so a meal with a non-veg curry holds a veg curry too. Meals may hold several curries, Fish Curry is wanted at least three times a week, and it Always comes with one of the veg curries. The bug is the one of the subzi case above: a link inside an uncapped part was not followed when the dish was added.',
    dishes: [FISH_CURRY, ...MANY_CURRIES],
    absent: ['cap:curry'],
    given: () => [{
      name: 'Fish Curry at least three times a week',
      spec: { template: 'limit', params: { match: is('id', FISH_CURRY.id), per: 'week', min: 3, strength: 'must' } },
    }],
    rules: (lib) => [caseLink(FISH_CURRY, { mode: 'comes', to: 'curry', values: VEG_CURRIES.map((n) => id(lib, n)) })],
    expect: [everyMealWithOneOf('Fish Curry', VEG_CURRIES), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'three-courses-in-one-lunch',
    group: 'Days and meals',
    name: 'Sambar, rasam and curd in every lunch',
    why: 'Wish S5: a South Indian lunch has sambar, then rasam, then curd. Meals may hold several curries, and four Always rules name the dishes of every lunch. The bug: a part with no cap is filled only by random steps, each trying one dish at one meal, so among many curries some lunch never got its Sambar or Rasam, and nothing after the search added a dish: the clean-up could only change, swap or remove one.',
    dishes: MANY_CURRIES,
    absent: ['cap:curry'],
    rules: (lib) => ['Rice', 'Sambar', 'Rasam', 'Curd'].map((n) => atLunch(lib, n)),
    expect: [
      everyPicked('Every lunch has Rice, Sambar, Rasam and Curd', lunch, (s, lib) =>
        ['Sambar', 'Rasam'].every((n) => partDishes(s, CASE_PART_ID.curry).includes(id(lib, n)))
        && partDishes(s, CASE_PART_ID.base).includes(id(lib, 'Rice')) && partDishes(s, CASE_PART_ID.extra).includes(id(lib, 'Curd'))),
      noHardProblems(),
    ],
  },
];
