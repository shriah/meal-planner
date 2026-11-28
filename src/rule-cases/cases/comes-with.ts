import { all, is, type PartSlot } from '@/planner';
import { bringMode, linkRule, mealRule, STRENGTH_COST } from '@/rules';
import type { BaseRecord, ComponentRecord, CurryRecord, ExtraRecord } from '@/types/component';
import { everyPartMeal, firstInPart, partDishes, ruleIssueNamed, atLeastPicked, eachPlanned, everyPicked, mealsPicked, mostPicked, nonePicked, someWeekPicks, type Pick, everyMealWith, everyMealWithOneOf, idsOf, nearNoRulesCount, neverWith, noHardProblems, notRarerThanNoRules, plannedAtLeast, yieldsTo } from '../expect';
import type { TagGroupRecord } from '@/types/tags';
import type { CaseLibrary, CaseRule, CaseWeeks, PlanExpectation, RuleCase } from '../types';
import { CASE_PARTS, caseLink, libraryOf, TEST_LIBRARY } from '../library';
import { CURRY_AT_EVERY_MEAL } from './days-meals';

const CREATED = '2026-01-01T00:00:00.000Z';
const fields = () => ({ dietary_tags: ['veg' as const], regional_tags: [], occasion_tags: [], frequency: 'normal' as const, created_at: CREATED });

// Case-only dishes (ids from 900). Pepper Rasam is an extra: the test library already has a curry named Rasam.
const IDIYAPPAM: BaseRecord = { ...fields(), id: 900, name: 'Idiyappam', componentType: 'base', base_category_id: 2, base_type: 'other' };
const STEW_VEG: CurryRecord = { ...fields(), id: 901, name: 'Kerala Stew (Veg)', componentType: 'curry', curry_category: 'stew' };
const STEW_NON_VEG: CurryRecord = { ...fields(), id: 902, name: 'Kerala Stew (Non-Veg)', componentType: 'curry', curry_category: 'stew' };
const MUTTON_CURRY: CurryRecord = { ...fields(), id: 903, name: 'Mutton Curry', componentType: 'curry', curry_category: 'mutton' };
const PEPPER_RASAM: ExtraRecord = { ...fields(), id: 904, name: 'Pepper Rasam', componentType: 'extra', extra_category_id: 11, extra_category: 'condiment' };
// A second crunchy extra for the cases where a conditional link ranks two extras.
const MURUKKU: ExtraRecord = { ...fields(), id: 907, name: 'Murukku', componentType: 'extra', extra_category_id: 12, extra_category: 'crunchy' };
const DISHES: ComponentRecord[] = [IDIYAPPAM, STEW_VEG, STEW_NON_VEG, MUTTON_CURRY, PEPPER_RASAM];
// The two stews again (ids from 905), the Veg one frequent and the Non-Veg one rare, in place of 901 and 902.
const FREQUENT_STEW_VEG: ComponentRecord = { ...STEW_VEG, id: 905, frequency: 'frequent' };
const RARE_STEW_NON_VEG: ComponentRecord = { ...STEW_NON_VEG, id: 906, frequency: 'rare' };
const DISHES_BY_FREQUENCY: ComponentRecord[] = [IDIYAPPAM, FREQUENT_STEW_VEG, RARE_STEW_NON_VEG];

/** A hand-written count limit on one dish, as the Rules page stores it (not an owned rule). */
export const limitRule = (dish: ComponentRecord, max: number, per: 'week' | 'day'): CaseRule => ({
  name: `Limit ${dish.name} to ${max} per ${per}`,
  spec: { template: 'limit', params: { match: is('id', dish.id), per, max, strength: 'must' } },
});

const STEWS = ['Kerala Stew (Veg)', 'Kerala Stew (Non-Veg)'];
const REPORT = 'The 2026-11-09 Idiyappam report: ';

/** The Monday lunch holds exactly these extras. */
const mondayLunchExtras = (names: string[]): PlanExpectation => ({
  says: `The pinned Monday lunch holds exactly the extras ${names.join(' and ')}`,
  check: (w) => {
    const want = names.map((n) => w.lib.dish(n).id).sort();
    const k = w.parts.filter((wk) => {
      const s = wk.find((x) => x.day === 'monday' && x.meal_slot === 'lunch');
      return s !== undefined && [...partDishes(s, w.lib.partId('Extras'))].sort().join() === want.join();
    }).length;
    return { pass: k === w.parts.length, got: `${k} of ${w.parts.length} weeks` };
  },
  highlights: (slot) => slot.day === 'monday' && slot.meal_slot === 'lunch',
});

const PAIRING_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'comes-with-either-stew',
    group: 'Pairings',
    name: 'Comes with either of two stews',
    why: `${REPORT}Idiyappam comes with Kerala Stew (Veg) or Kerala Stew (Non-Veg): every Idiyappam meal has one of them, and over the weeks both turn up.`,
    dishes: DISHES,
    rules: (lib) => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: STEWS.map((n) => lib.dish(n).id) })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [
      everyMealWithOneOf('Idiyappam', STEWS),
      eachPlanned(STEWS, 'Idiyappam'),
      nearNoRulesCount('Idiyappam'),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'comes-with-respects-frequency',
    group: 'Pairings',
    name: 'Comes with a frequent stew more often than a rare one',
    why: `${REPORT}"prefer frequent / avoid rare" still holds among a link's dishes: Idiyappam comes with Kerala Stew (Veg), which is frequent, or Kerala Stew (Non-Veg), which is rare; both turn up, the frequent one at least half again as often (a week has only two or three Idiyappam meals, so the rare stew still gets its turn in many weeks).`,
    dishes: DISHES_BY_FREQUENCY,
    rules: (lib) => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: STEWS.map((n) => lib.dish(n).id) })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [
      eachPlanned(STEWS, 'Idiyappam'),
      {
        says: 'Kerala Stew (Veg) is planned with Idiyappam at least half again as often as Kerala Stew (Non-Veg)',
        check: (w) => {
          const idi = w.lib.dish('Idiyappam').id;
          const meals = w.parts.flat().filter((s) => idsOf(s).includes(idi));
          const count = (name: string) => meals.filter((s) => idsOf(s).includes(w.lib.dish(name).id)).length;
          const [frequent, rare] = STEWS.map(count);
          return { pass: 2 * frequent >= 3 * rare, got: `${frequent} with Kerala Stew (Veg), ${rare} with Kerala Stew (Non-Veg)` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idiyappam').id),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'comes-with-curry-to-extra',
    group: 'Pairings',
    name: 'A curry comes with an extra',
    why: `${REPORT}a curry can bring an extra: Mutton Curry comes with Pepper Rasam wherever it is planned.`,
    dishes: DISHES,
    rules: () => [caseLink(MUTTON_CURRY, { mode: 'comes', to: 'extra', values: [PEPPER_RASAM.id] })],
    given: () => [CURRY_AT_EVERY_MEAL],
    expect: [everyMealWith('Mutton Curry', ['Pepper Rasam'])],
  },
  {
    kind: 'plan',
    id: 'comes-with-from-base-and-curry',
    group: 'Pairings',
    name: 'A base and its curry each bring an extra',
    why: `${REPORT}a meal holds what each of its dishes brings: Rice brings Papad and Mutton Curry brings Pepper Rasam.`,
    dishes: DISHES,
    rules: (lib) => [
      caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [lib.dish('Papad').id] }),
      caseLink(MUTTON_CURRY, { mode: 'comes', to: 'extra', values: [PEPPER_RASAM.id] }),
    ],
    pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Curry')]: [MUTTON_CURRY.id] } },
    expect: [mondayLunchExtras(['Papad', 'Pepper Rasam'])],
  },
  {
    kind: 'plan',
    id: 'comes-with-two-links',
    group: 'Pairings',
    name: 'Two links from one dish',
    why: `${REPORT}a dish with two comes-with links brings both: Idli comes with Coconut Chutney and with Tomato Chutney.`,
    dishes: DISHES,
    rules: (lib) => [
      caseLink(lib.dish('Idli'), { mode: 'comes', to: 'extra', values: [lib.dish('Coconut Chutney').id] }),
      caseLink(lib.dish('Idli'), { mode: 'comes', to: 'extra', values: [lib.dish('Tomato Chutney').id] }),
    ],
    expect: [everyMealWith('Idli', ['Coconut Chutney', 'Tomato Chutney'])],
  },
  {
    kind: 'plan',
    id: 'comes-with-usually',
    group: 'Pairings',
    name: 'Usually comes with a stew',
    why: `${REPORT}a Usually link is a preference: Idiyappam is still planned about as often, and usually has the stew.`,
    dishes: DISHES,
    rules: () => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [STEW_VEG.id], strength: 'usually' })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [
      nearNoRulesCount('Idiyappam'),
      {
        says: 'Kerala Stew (Veg) is in most of the Idiyappam meals',
        check: (w) => {
          const idi = w.lib.dish('Idiyappam').id;
          const stew = w.lib.dish('Kerala Stew (Veg)').id;
          const meals = w.parts.flat().filter((s) => idsOf(s).includes(idi));
          const k = meals.filter((s) => idsOf(s).includes(stew)).length;
          return { pass: meals.length > 0 && k * 2 > meals.length, got: `${k} of ${meals.length}` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idiyappam').id),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'comes-with-curry-type',
    group: 'Pairings',
    name: 'Comes with a curry type',
    why: `${REPORT}a link can name a curry type: Idiyappam comes with a stew, and either stew meets it.`,
    dishes: DISHES,
    rules: (lib) => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', kind: 'category', values: [lib.category('stew').id] })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [everyMealWithOneOf('Idiyappam', STEWS)],
  },
  {
    kind: 'plan',
    id: 'comes-with-chain',
    group: 'Pairings',
    name: 'A brought dish brings its own',
    why: `${REPORT}what a dish brings brings its own: Idiyappam brings Kerala Stew (Veg), which brings Pepper Rasam.`,
    dishes: DISHES,
    rules: () => [
      caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [STEW_VEG.id] }),
      caseLink(STEW_VEG, { mode: 'comes', to: 'extra', values: [PEPPER_RASAM.id] }),
    ],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [everyMealWith('Idiyappam', ['Kerala Stew (Veg)', 'Pepper Rasam'])],
  },
  {
    kind: 'plan',
    id: 'only-with-bases-still-limits',
    group: 'Pairings',
    name: 'Only-with bases still limits a curry',
    why: `${REPORT}a curry that goes only with certain bases is kept to them, and is still planned; and it is not brought to them: some Idli or Dosa meal has another curry.`,
    rules: (lib) => [
      caseLink(lib.dish('Sambar'), { mode: 'with', to: 'base', values: [lib.dish('Idli').id, lib.dish('Dosa').id] }),
    ],
    given: () => [CURRY_AT_EVERY_MEAL],
    expect: [
      neverWith('Sambar', 'Pongal'),
      plannedAtLeast('Sambar', 1),
      {
        says: 'Some Idli or Dosa meal has no Sambar (the link limits Sambar, it does not bring it)',
        check: (w) => {
          const sambar = w.lib.dish('Sambar').id;
          const bases = [w.lib.dish('Idli').id, w.lib.dish('Dosa').id];
          const meals = w.parts.flat().filter((s) => bases.some((b) => idsOf(s).includes(b)));
          const without = meals.filter((s) => !idsOf(s).includes(sambar)).length;
          return { pass: without > 0, got: `${without} of ${meals.length} Idli and Dosa meals` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idli').id) || idsOf(slot).includes(lib.dish('Dosa').id),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'old-only-with-still-limits',
    group: 'Pairings',
    name: 'Only-with curries still limits a base',
    why: `${REPORT}a base that goes only with certain curries is kept to them: every Idiyappam meal has a stew. That an old only-with link does not bring is pinned by the owned.test.ts unit test that the avoid_with link still reads as mode 'with'; a curry at every meal makes it unobservable here.`,
    dishes: DISHES,
    rules: () => [caseLink(IDIYAPPAM, { mode: 'with', to: 'curry', values: [STEW_VEG.id, STEW_NON_VEG.id] })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast']), CURRY_AT_EVERY_MEAL],
    expect: [everyMealWithOneOf('Idiyappam', STEWS)],
  },
  {
    kind: 'plan',
    id: 'comes-with-clash',
    group: 'Pairings',
    name: 'Two Always links to curries clash',
    why: `${REPORT}two Always curries for one base cannot share a curry slot: the older link wins, the base is still planned, and no hard rule is reported broken.`,
    dishes: DISHES,
    rules: () => [
      caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [STEW_VEG.id] }),
      caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [MUTTON_CURRY.id] }),
    ],
    given: () => [mealRule(IDIYAPPAM, ['breakfast'])],
    expect: [
      plannedAtLeast('Idiyappam', 4),
      everyMealWith('Idiyappam', ['Kerala Stew (Veg)']),
      yieldsTo('Idiyappam', 'Kerala Stew (Veg)'),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'brought-side-ignores-its-limit',
    group: 'Pairings',
    name: "A brought side's limit does not make its base rarer",
    why: `${REPORT}Kerala Stew (Veg) was limited to once a week, and Idiyappam, which always comes with it, became rarer: a brought dish's own limit made its base rarer. A brought dish's limits only rank the pick among a link's dishes.`,
    dishes: DISHES,
    rules: (lib) => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [lib.dish('Kerala Stew (Veg)').id] })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast']), limitRule(STEW_VEG, 1, 'week')],
    expect: [nearNoRulesCount('Idiyappam'), everyMealWith('Idiyappam', ['Kerala Stew (Veg)']), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'brought-side-ignores-its-limit-usually',
    group: 'Pairings',
    name: "A usually-brought side's limit does not make its base rarer",
    why: `${REPORT}as the Always case, with a Usually link: a brought dish's own limit made its base rarer. The stew is still in at least 3 of 4 Idiyappam meals.`,
    dishes: DISHES,
    rules: () => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [STEW_VEG.id], strength: 'usually' })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast']), limitRule(STEW_VEG, 1, 'week')],
    expect: [
      nearNoRulesCount('Idiyappam'),
      {
        says: 'Kerala Stew (Veg) is in at least 3 of 4 Idiyappam meals',
        check: (w) => {
          const idi = w.lib.dish('Idiyappam').id;
          const stew = w.lib.dish('Kerala Stew (Veg)').id;
          const meals = w.parts.flat().filter((s) => idsOf(s).includes(idi));
          const k = meals.filter((s) => idsOf(s).includes(stew)).length;
          return { pass: meals.length > 0 && k * 4 >= meals.length * 3, got: `${k} of ${meals.length}` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idiyappam').id),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'limit-ranks-a-links-dishes',
    group: 'Pairings',
    name: "A limit ranks the dishes of a link",
    why: `${REPORT}Idiyappam comes with a frequent Kerala Stew (Veg) or a rare Kerala Stew (Non-Veg), and the frequent one is limited to once a week. Frequency alone would pick the frequent stew for most meals; the limit ranks it down, so it is in at most one Idiyappam meal a week and the others take the other stew. A brought dish's limit no longer counts against its base, so only the limit ranking the link's dishes can hold this. The frequent stew must still get its one meal in most weeks: a pick made while the search briefly had it in another meal was never revisited, crowding it out of the link.`,
    dishes: DISHES_BY_FREQUENCY,
    rules: (lib) => [caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [lib.dish('Kerala Stew (Veg)').id, lib.dish('Kerala Stew (Non-Veg)').id] })],
    given: () => [mealRule(IDIYAPPAM, ['breakfast']), limitRule(FREQUENT_STEW_VEG, 1, 'week')],
    expect: [
      everyMealWithOneOf('Idiyappam', STEWS),
      {
        says: 'Kerala Stew (Veg) is in at most one Idiyappam meal in any week',
        check: (w) => {
          const idi = w.lib.dish('Idiyappam').id;
          const stew = w.lib.dish('Kerala Stew (Veg)').id;
          const bad = w.parts.filter((wk) => wk.filter((s) => idsOf(s).includes(idi) && idsOf(s).includes(stew)).length > 1).length;
          return { pass: bad === 0, got: `${bad} of ${w.parts.length} weeks have more` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idiyappam').id),
      },
      {
        // Every week has an Idiyappam meal and the limit allows the frequent stew once in each; 6 of 8 leaves
        // room for a week the search ends with another breakfast holding it.
        says: 'Kerala Stew (Veg) is in an Idiyappam meal in at least 6 of 8 weeks',
        check: (w) => {
          const idi = w.lib.dish('Idiyappam').id;
          const stew = w.lib.dish('Kerala Stew (Veg)').id;
          const good = w.parts.filter((wk) => wk.some((s) => idsOf(s).includes(idi) && idsOf(s).includes(stew))).length;
          return { pass: good * 8 >= w.parts.length * 6, got: `${good} of ${w.parts.length} weeks` };
        },
        highlights: (slot, lib) => idsOf(slot).includes(lib.dish('Idiyappam').id),
      },
    ],
  },
  {
    kind: 'plan',
    id: 'brought-chain-ignores-limit',
    group: 'Pairings',
    name: "A limit on the end of a chain does not make the base rarer",
    why: `${REPORT}Idiyappam brings Kerala Stew (Veg), which brings Pepper Rasam, limited to once a week: a brought dish's own limit, two links down, made the base rarer. The links alone make Idiyappam more frequent than with no rules, so only "not rarer" is checked.`,
    dishes: DISHES,
    rules: () => [
      caseLink(IDIYAPPAM, { mode: 'comes', to: 'curry', values: [STEW_VEG.id] }),
      caseLink(STEW_VEG, { mode: 'comes', to: 'extra', values: [PEPPER_RASAM.id] }),
    ],
    given: () => [mealRule(IDIYAPPAM, ['breakfast']), limitRule(PEPPER_RASAM, 1, 'week')],
    expect: [notRarerThanNoRules('Idiyappam'), everyMealWith('Idiyappam', ['Kerala Stew (Veg)', 'Pepper Rasam'])],
  },

];

// "Papad only with Rice and Sambar": Rice comes with Papad when the meal's curry is Sambar.
const PAPAD_RULE = 'Papad only with Rice and Sambar: ';
const dishId = (lib: CaseLibrary, name: string) => lib.dish(name).id;
const hasDish = (name: string): Pick => (s, lib) => idsOf(s).includes(dishId(lib, name));
const curryIs = (...names: string[]): Pick => (s, lib) => {
  const curry = firstInPart(s, lib, 'Curry');
  return curry !== undefined && names.some((n) => curry === dishId(lib, n));
};
const otherCurry = (...names: string[]): Pick => (s, lib) => firstInPart(s, lib, 'Curry') !== undefined && !curryIs(...names)(s, lib);
const subziIs = (name: string): Pick => (s, lib) => firstInPart(s, lib, 'Subzi') === dishId(lib, name);
const baseIs = (...names: string[]): Pick => (s, lib) => {
  const base = firstInPart(s, lib, 'Base');
  return base !== undefined && names.some((n) => base === dishId(lib, n));
};
const allOf = (...picks: Pick[]): Pick => (s, lib) => picks.every((p) => p(s, lib));
const not = (p: Pick): Pick => (s, lib) => !p(s, lib);

const riceSambar = allOf(baseIs('Rice'), curryIs('Sambar'));
const papad = hasDish('Papad');

/** Rice + Sambar meals stay within x1.5 of the count without the case's rules, which must itself be at least MIN_BASELINE. */
const MIN_BASELINE = 8;
const nearNoRulesRiceSambar: PlanExpectation = {
  says: `Rice with Sambar is planned about as often as without the case's rules (which has at least ${MIN_BASELINE} such meals)`,
  check: (w, ctx) => {
    const total = mealsPicked(w, riceSambar).length;
    const base = mealsPicked(ctx.baseline(), riceSambar).length;
    const pass = base >= MIN_BASELINE && total >= base / 1.5 && total <= base * 1.5;
    return { pass, got: `${total} (${base} without the rules)` };
  },
  highlights: (slot, lib) => riceSambar(slot, lib),
};

const MORE_THAN_TWO = someWeekPicks('Some week has more than 2 Rice meals with Sambar, so a limit of 2 Papad a week binds', riceSambar, 2);

const papadWhen = (when: { curry?: string[]; subzi?: string[] }, extra: { strength?: 'usually'; scope?: { meals: ['lunch'] }; values?: string[] } = {}) =>
  (lib: CaseLibrary): CaseRule[] => [
    caseLink(lib.dish('Rice'), {
      mode: 'comes',
      to: 'extra',
      values: (extra.values ?? ['Papad']).map((n) => dishId(lib, n)),
      when: { ...(when.curry && { curry: when.curry.map((n) => dishId(lib, n)) }), ...(when.subzi && { subzi: when.subzi.map((n) => dishId(lib, n)) }) },
      ...(extra.strength && { strength: extra.strength }),
      ...(extra.scope && { scope: extra.scope }),
    }),
  ];

const papadOnSambar = papadWhen({ curry: ['Sambar'] });
const EVERY_RICE_SAMBAR_HAS_PAPAD = everyPicked('Every Rice meal with Sambar has Papad', riceSambar, papad);
const NO_OTHER_PAPAD = [
  nonePicked('No Rice meal with another curry has Papad', allOf(baseIs('Rice'), otherCurry('Sambar')), papad),
  nonePicked('No Idli or Dosa meal with Sambar has Papad', allOf(baseIs('Idli', 'Dosa'), curryIs('Sambar')), papad),
];

const SUBZI_AT_EVERY_MEAL: CaseRule = {
  name: 'A subzi at every meal',
  spec: { template: 'require', params: { match: is('componentType', 'subzi'), min: 1, strength: 'must' } },
};
/** Rice comes with Sambar, so Rice and Sambar meals are common enough to check. */
const riceWithSambar = (lib: CaseLibrary, strength?: 'usually' | 'sometimes') =>
  caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [dishId(lib, 'Sambar')], ...(strength && { strength }) });

function conditionalCases(): RuleCase[] {
  return [
    {
      kind: 'plan',
      id: 'when-curry-brings',
      group: 'Pairings',
      name: 'Papad comes with Rice only when the curry is Sambar',
      why: `${PAPAD_RULE}Rice comes with Papad when the meal has Sambar: every Rice and Sambar meal has Papad, and no Rice meal with another curry, nor Idli or Dosa with Sambar, is given it by the link.`,
      rules: papadOnSambar,
      given: () => [CURRY_AT_EVERY_MEAL],
      expect: [EVERY_RICE_SAMBAR_HAS_PAPAD, ...NO_OTHER_PAPAD, noHardProblems()],
    },
    {
      kind: 'plan',
      id: 'when-curry-keeps-curry-count',
      group: 'Pairings',
      name: 'A conditional link does not make Rice with Sambar rarer',
      why: `${PAPAD_RULE}the link waits for Sambar, so it must not crowd Sambar out of the Rice meals it was made for: Rice and Sambar meals stay within x1.5 of the count with no rules, and still have Papad. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadOnSambar,
      given: (lib) => [CURRY_AT_EVERY_MEAL, riceWithSambar(lib, 'sometimes')],
      expect: [nearNoRulesRiceSambar, EVERY_RICE_SAMBAR_HAS_PAPAD],
    },
    {
      kind: 'plan',
      id: 'when-curry-usually',
      group: 'Pairings',
      name: 'Usually papad with Rice when the curry is Sambar',
      why: `${PAPAD_RULE}a Usually conditional link is a preference: Papad is in at least 3 of 4 Rice and Sambar meals. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadWhen({ curry: ['Sambar'] }, { strength: 'usually' }),
      given: (lib) => [CURRY_AT_EVERY_MEAL, riceWithSambar(lib, 'sometimes')],
      expect: [atLeastPicked('There are at least 8 Rice meals with Sambar', riceSambar, 8), mostPicked('Papad is in at least 3 of 4 Rice meals with Sambar', riceSambar, papad, 3, 4)],
    },
    {
      kind: 'plan',
      id: 'when-curry-two-curries',
      group: 'Pairings',
      name: 'Papad comes with Rice when the curry is Sambar or Rasam',
      why: `${PAPAD_RULE}a condition naming two curries is met by either: every Rice meal with Sambar or with Rasam has Papad. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadWhen({ curry: ['Sambar', 'Rasam'] }),
      given: () => [CURRY_AT_EVERY_MEAL],
      expect: [
        everyPicked('Every Rice meal with Sambar has Papad', riceSambar, papad),
        everyPicked('Every Rice meal with Rasam has Papad', allOf(baseIs('Rice'), curryIs('Rasam')), papad),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-and-subzi',
      group: 'Pairings',
      name: 'Papad comes with Rice when the curry is Sambar and the subzi Beans Poriyal',
      why: `${PAPAD_RULE}the parts of a condition are all required: only a Rice meal with Sambar and Beans Poriyal has Papad, not Sambar with another or no subzi, nor Beans Poriyal with another curry (a pinned Monday lunch of Rice, Rasam and Beans Poriyal).`,
      rules: papadWhen({ curry: ['Sambar'], subzi: ['Beans Poriyal'] }),
      given: (lib) => [CURRY_AT_EVERY_MEAL, SUBZI_AT_EVERY_MEAL, riceWithSambar(lib, 'sometimes')],
      expect: [
        everyPicked('Every Rice meal with Sambar and Beans Poriyal has Papad', allOf(riceSambar, subziIs('Beans Poriyal')), papad),
        nonePicked('No Rice meal with Sambar and another or no subzi has Papad', allOf(riceSambar, not(subziIs('Beans Poriyal'))), papad),
        mondayLunchHas('Papad', false, 'pinned Monday lunch of Rice, Rasam and Beans Poriyal'),
      ],
      pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Rasam').id], [TEST_LIBRARY.partId('Subzi')]: [TEST_LIBRARY.dish('Beans Poriyal').id] } },
    },
    {
      kind: 'plan',
      id: 'when-curry-chain',
      group: 'Pairings',
      name: 'Papad waits for a curry that Rice itself brings',
      why: `${PAPAD_RULE}Rice always comes with Sambar, and Papad waits for Sambar: the condition is met by a curry another link brought, so every Rice meal has Sambar and Papad. Passes today because the planner ignores the condition and brings the dish to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadOnSambar,
      given: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [dishId(lib, 'Sambar')] })],
      expect: [everyPicked('Every Rice meal has Sambar and Papad', baseIs('Rice'), allOf(curryIs('Sambar'), papad))],
    },
    {
      kind: 'plan',
      id: 'when-curry-subzi',
      group: 'Pairings',
      name: 'A subzi comes with Rice when the curry is Sambar',
      why: `${PAPAD_RULE}a condition can wait to bring a subzi too: Rice comes with Beans Poriyal when the meal has Sambar, so every Rice and Sambar meal has it. Passes today because the planner ignores the condition and brings the dish to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'subzi', values: [dishId(lib, 'Beans Poriyal')], when: { curry: [dishId(lib, 'Sambar')] } })],
      given: () => [CURRY_AT_EVERY_MEAL],
      expect: [everyPicked('Every Rice meal with Sambar has Beans Poriyal', riceSambar, subziIs('Beans Poriyal'))],
    },
    {
      kind: 'plan',
      id: 'when-curry-scope',
      group: 'Pairings',
      name: 'A conditional link keeps its meals',
      why: `${PAPAD_RULE}the link applies to lunch only: Rice and Sambar lunches have Papad and no Rice and Sambar dinner has it from the link. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadWhen({ curry: ['Sambar'] }, { scope: { meals: ['lunch'] } }),
      given: (lib) => [CURRY_AT_EVERY_MEAL, riceWithSambar(lib)],
      expect: [
        everyPicked('Every Rice lunch with Sambar has Papad', allOf(riceSambar, (s) => s.meal_slot === 'lunch'), papad),
        nonePicked('No Rice dinner with Sambar has Papad', allOf(riceSambar, (s) => s.meal_slot === 'dinner'), papad),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-beats-plain-subzi',
      group: 'Pairings',
      name: 'A conditional subzi link beats an older plain one',
      why: `${PAPAD_RULE}Rice usually comes with Aloo Gobi (an older link) and with Beans Poriyal when the meal has Sambar: the conditional one is firmer for its meals, so every Rice and Sambar meal has Beans Poriyal, and other Rice meals mostly keep Aloo Gobi.`,
      rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'subzi', values: [dishId(lib, 'Beans Poriyal')], when: { curry: [dishId(lib, 'Sambar')] } })],
      given: (lib) => [
        caseLink(lib.dish('Rice'), { mode: 'comes', to: 'subzi', values: [dishId(lib, 'Aloo Gobi')], strength: 'usually' }),
        CURRY_AT_EVERY_MEAL,
        SUBZI_AT_EVERY_MEAL,
      ],
      expect: [
        everyPicked('Every Rice meal with Sambar has Beans Poriyal', riceSambar, subziIs('Beans Poriyal')),
        mostPicked('Aloo Gobi is in most other Rice meals', allOf(baseIs('Rice'), not(curryIs('Sambar'))), subziIs('Aloo Gobi'), 1, 2),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-ignores-limit',
      group: 'Pairings',
      name: "A brought dish's limit does not stop a conditional link",
      why: `${PAPAD_RULE}Papad is limited to twice a week: its limit only ranks a pick, so every Rice and Sambar meal still has Papad, no hard rule is broken and Rice with Sambar is not made rarer. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadOnSambar,
      given: (lib) => [limitRule(lib.dish('Papad'), 2, 'week'), CURRY_AT_EVERY_MEAL, riceWithSambar(lib, 'sometimes')],
      expect: [MORE_THAN_TWO, EVERY_RICE_SAMBAR_HAS_PAPAD, noHardProblems(), nearNoRulesRiceSambar],
    },
    {
      kind: 'plan',
      id: 'when-curry-ranks-two-extras',
      group: 'Pairings',
      name: 'A conditional link ranks its two extras by the limit',
      why: `${PAPAD_RULE}Rice comes with Papad or Murukku when the meal has Sambar, and Papad is limited to twice a week: every Rice and Sambar meal has one of them, and the limit ranks Papad down so it is in at most two meals a week. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      dishes: [MURUKKU],
      rules: papadWhen({ curry: ['Sambar'] }, { values: ['Papad', 'Murukku'] }),
      given: (lib) => [limitRule(lib.dish('Papad'), 2, 'week'), CURRY_AT_EVERY_MEAL, riceWithSambar(lib, 'sometimes')],
      expect: [
        MORE_THAN_TWO,
        everyPicked('Every Rice meal with Sambar has Papad or Murukku', riceSambar, (s, lib) => papad(s, lib) || hasDish('Murukku')(s, lib)),
        {
          says: 'Papad is in at most two meals in any week',
          check: (w) => {
            const bad = w.parts.filter((wk) => wk.filter((s) => papad(s, w.lib)).length > 2).length;
            return { pass: bad === 0, got: `${bad} of ${w.parts.length} weeks have more` };
          },
          highlights: (slot, lib) => papad(slot, lib),
        },
        someWeekPicks('Some week has Murukku', hasDish('Murukku'), 0),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-extras-cap-full',
      group: 'Pairings',
      name: 'A conditional extra that would break the extras cap is left out',
      why: `${PAPAD_RULE}Rice is a breakfast dish that usually comes with Pickle and Curd, which fill the breakfast cap of 2 extras, and usually with Papad when the meal has Sambar: Papad cannot fit, so it is left out and reported as a soft problem, never a third extra, and Rice and Sambar breakfasts are as many as without the link. The bug: the planner judged Sambar with the Papad it would bring, so a full extras cap moved the curry away.`,
      rules: papadWhen({ curry: ['Sambar'] }, { strength: 'usually' }),
      given: (lib) => [
        mealRule(lib.dish('Rice'), ['breakfast']),
        caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [dishId(lib, 'Pickle')], strength: 'usually' }),
        caseLink(lib.dish('Rice'), { mode: 'comes', to: 'extra', values: [dishId(lib, 'Curd')], strength: 'usually' }),
        CURRY_AT_EVERY_MEAL,
        riceWithSambar(lib, 'sometimes'),
      ],
      expect: [
        nearNoRulesRiceSambar,
        nonePicked('No Rice and Sambar breakfast has more than 2 extras', riceSambar, (s, lib) => partDishes(s, lib.partId('Extras')).length > 2),
        noHardProblems(),
        reportedWhereMissing('Every Rice and Sambar breakfast without Papad has a soft problem naming the link, and some has one', riceSambar, 'Papad'),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-locked-curry',
      group: 'Locks and picks',
      name: 'A locked Sambar meets the condition',
      why: `${PAPAD_RULE}Monday lunch is locked to Rice and Sambar: the locked curry meets the condition, so the meal has Papad in every week, and so does every other Rice and Sambar meal. Passes today because the planner ignores the condition and brings Papad to every Rice meal, which is also what this case wants; it guards the condition once the planner reads it.`,
      rules: papadOnSambar,
      given: () => [CURRY_AT_EVERY_MEAL],
      pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Sambar').id] } },
      expect: [mondayLunchHas('Papad', true), EVERY_RICE_SAMBAR_HAS_PAPAD],
    },
    {
      kind: 'plan',
      id: 'when-curry-locked-other-curry',
      group: 'Locks and picks',
      name: 'A locked other curry does not meet the condition',
      why: `${PAPAD_RULE}Monday lunch is locked to Rice and Rasam: the locked curry does not meet the condition, so the link never brings Papad to it, while other Rice and Sambar meals still have Papad.`,
      rules: papadOnSambar,
      given: () => [CURRY_AT_EVERY_MEAL],
      pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Rasam').id] } },
      expect: [mondayLunchHas('Papad', false), EVERY_RICE_SAMBAR_HAS_PAPAD],
    },
    {
      kind: 'plan',
      id: 'when-curry-lock-nudge',
      group: 'Locks and picks',
      name: 'Locking Papad with Rice makes Sambar more likely',
      why: `${PAPAD_RULE}Monday lunch is locked to Rice with Papad: the user locked the dish the link brings, so the planner nudges that meal toward Sambar, the curry the link waits for. Monday lunch has Sambar in at least 6 of 8 weeks, and in more weeks than with the same locks and no link, though Sambar is strongly avoided. The bug: the search never let the link move the curry; the only pull toward Sambar was that a Papad the link would bring stops paying "Curries, subzis and extras only when a rule asks", too weak to beat a Strongly avoided curry.`,
      rules: papadOnSambar,
      given: (lib) => [CURRY_AT_EVERY_MEAL, avoidSambarStrongly(lib)],
      pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Rice').id], [TEST_LIBRARY.partId('Extras')]: [TEST_LIBRARY.dish('Papad').id] } },
      expect: [mondayLunchSambarNudged()],
    },
    {
      kind: 'plan',
      id: 'when-curry-blind-link-pick',
      group: 'Pairings',
      name: "A conditional link does not steer another link's curry",
      why: `${PAPAD_RULE}Rice always comes with Sambar or Rasam, Papad is never at dinner, and Rice comes with Papad when the curry is Sambar: Rice and Sambar dinners stay within x1.5 of the count without the Papad link, and every Rice and Sambar lunch has Papad. The bug: the pick between Sambar and Rasam was scored with the Papad the conditional link would bring, so at dinner the missing Papad ranked Sambar down and Rice dinners never had Sambar.`,
      rules: papadOnSambar,
      given: (lib) => [
        caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [dishId(lib, 'Sambar'), dishId(lib, 'Rasam')] }),
        papadNotAtDinner(lib),
        preferRiceStrongly(lib),
      ],
      expect: [
        nearNoRules('Rice with Sambar at dinner', allOf(riceSambar, (s) => s.meal_slot === 'dinner')),
        everyPicked('Every Rice lunch with Sambar has Papad', allOf(riceSambar, (s) => s.meal_slot === 'lunch'), papad),
      ],
    },
    {
      kind: 'plan',
      id: 'when-curry-retried-after-polish',
      group: 'Pairings',
      name: 'A conditional side kept out by an extra comes once the extra goes',
      why: `${PAPAD_RULE}Rice always comes with Sambar, Papad is never with Pickle, Pickle is slightly preferred, and Rice comes with Papad when the curry is Sambar: every Rice and Sambar meal has Papad, or the Pickle that keeps it out. The bug: Papad was refused while a passing Pickle sat in the meal, and when the final clean-up then dropped the Pickle nothing brought Papad again, leaving a Rice and Sambar meal with neither.`,
      rules: papadOnSambar,
      given: (lib) => [
        CURRY_AT_EVERY_MEAL,
        caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [dishId(lib, 'Sambar')] }),
        {
          name: 'Papad never with Pickle',
          spec: { template: 'avoid_with', params: { match: is('id', dishId(lib, 'Papad')), with: is('id', dishId(lib, 'Pickle')), strength: 'must' } },
        },
        { name: 'Prefer Pickle', spec: { template: 'prefer', params: { match: is('id', dishId(lib, 'Pickle')), direction: 'prefer', weight: 1 } } },
      ],
      expect: [everyPicked('Every Rice meal with Sambar has Papad or Pickle', riceSambar, (s, lib) => papad(s, lib) || hasDish('Pickle')(s, lib))],
    },
  ];
}

/** A hand-written "Never include Papad at dinner", as the Rules page stores it (not an owned rule). */
const papadNotAtDinner = (lib: CaseLibrary): CaseRule => ({
  name: 'Never include Papad at dinner',
  spec: { template: 'exclude', params: { match: is('id', dishId(lib, 'Papad')), scope: { meals: ['dinner'] }, strength: 'must' } },
});

/** Prefer Rice, Strongly: makes Rice common enough at each meal to count its curries. */
const preferRiceStrongly = (lib: CaseLibrary): CaseRule => ({
  name: 'Prefer Rice',
  spec: { template: 'prefer', params: { match: is('id', dishId(lib, 'Rice')), direction: 'prefer', weight: 4 } },
});

/** The meals `where` picks stay within x1.5 of the count without the case's rules, which must itself be at least MIN_BASELINE. */
const nearNoRules = (what: string, where: Pick): PlanExpectation => ({
  says: `${what} is planned about as often as without the case's rules (which has at least ${MIN_BASELINE} such meals)`,
  check: (w, ctx) => {
    const total = mealsPicked(w, where).length;
    const base = mealsPicked(ctx.baseline(), where).length;
    const pass = base >= MIN_BASELINE && total >= base / 1.5 && total <= base * 1.5;
    return { pass, got: `${total} (${base} without the rules)` };
  },
  highlights: (slot, lib) => where(slot, lib),
});

/** Avoid Sambar, Strongly: a push on the curry firmer than "only when a rule asks" and softer than an Always link. */
const avoidSambarStrongly = (lib: CaseLibrary): CaseRule => ({
  name: 'Avoid Sambar',
  spec: { template: 'prefer', params: { match: is('id', dishId(lib, 'Sambar')), direction: 'avoid', weight: 4 } },
});

/** Monday lunch has Sambar in at least 6 of 8 weeks, and in more weeks than with the same pins and no case rules. */
function mondayLunchSambarNudged(): PlanExpectation {
  const isMondayLunch = (s: PartSlot) => s.day === 'monday' && s.meal_slot === 'lunch';
  const weeksWithSambar = (w: CaseWeeks) => w.parts.filter((wk) => wk.some((s) => isMondayLunch(s) && curryIs('Sambar')(s, w.lib))).length;
  return {
    says: 'Monday lunch has Sambar in at least 6 of 8 weeks, and in more weeks than without the link',
    check: (w, ctx) => {
      const k = weeksWithSambar(w);
      const base = weeksWithSambar(ctx.baseline());
      return { pass: k >= (w.parts.length * 3) / 4 && k > base, got: `${k} of ${w.parts.length} weeks (${base} without the link)` };
    },
    highlights: (slot) => isMondayLunch(slot),
  };
}

/** `recordsOf` numbers a case's own rules first, so its first rule is stored with id 1. */
const OWN_RULE_ID = 1;

/**
 * Every meal `where` picks that lacks `dish` has a soft problem from the case's first rule naming `dish` in
 * that meal; at least one such meal exists, so the check is not empty.
 */
function reportedWhereMissing(says: string, where: Pick, dish: string): PlanExpectation {
  const missing = (s: PartSlot, lib: CaseLibrary) => where(s, lib) && !idsOf(s).includes(dishId(lib, dish));
  return {
    says,
    check: (w) => {
      const id = dishId(w.lib, dish);
      let n = 0;
      let reported = 0;
      w.parts.forEach((wk, k) => {
        for (const s of wk) {
          if (!missing(s, w.lib)) continue;
          n++;
          const named = w.soft[k].some((j) => j.ruleId === OWN_RULE_ID && j.group.componentId === id && j.group.day === s.day && j.group.meal === s.meal_slot);
          if (named) reported++;
        }
      });
      return { pass: n > 0 && reported === n, got: `${reported} of ${n} meals without ${dish} reported` };
    },
    highlights: missing,
  };
}

/** The pinned Monday lunch has the dish in every week, or in none. */
function mondayLunchHas(dish: string, has: boolean, meal = 'pinned Monday lunch'): PlanExpectation {
  const at = (w: CaseWeeks, wk: PartSlot[]) => {
    const slot = wk.find((x) => x.day === 'monday' && x.meal_slot === 'lunch');
    return slot !== undefined && idsOf(slot).includes(w.lib.dish(dish).id);
  };
  return {
    says: has ? `The ${meal} has ${dish} in every week` : `The ${meal} never has ${dish} from the link`,
    check: (w) => {
      const k = w.parts.filter((wk) => at(w, wk)).length;
      return { pass: has ? k === w.parts.length : k === 0, got: `${k} of ${w.parts.length} weeks` };
    },
    highlights: (slot) => slot.day === 'monday' && slot.meal_slot === 'lunch',
  };
}

// ─── Links over a library's own parts ────────────────────────────────────────────

const OWN = (id: number, name: string, part_id: number): ComponentRecord & { part_id: number } => ({
  ...fields(), id, name, componentType: 'base', part_id,
});
// Ids out of position order: nothing may lean on a part's id to find its place.
const MAIN = 7;
const SIDE = 3;
const DESSERT = 5;
const MEAL_PARTS = [{ id: MAIN, name: 'Main', varied: true }, { id: SIDE, name: 'Side', varied: true }, { id: DESSERT, name: 'Dessert', varied: false }];
const MEAL_DISHES = [OWN(1, 'Biryani', MAIN), OWN(2, 'Pulao', MAIN), OWN(11, 'Raita', SIDE), OWN(12, 'Salan', SIDE), OWN(21, 'Kheer', DESSERT)];
const MEAL_LIBRARY = libraryOf(MEAL_DISHES, { parts: MEAL_PARTS });
const mealOwner = (name: string) => {
  const d = MEAL_LIBRARY.dish(name) as ComponentRecord & { part_id: number };
  return { id: d.id, name: d.name, part_id: d.part_id };
};
const holds = (partId: number, id: number) => (s: PartSlot) => partDishes(s, partId).includes(id);

// A Main, a Curry and an Extra: the extra is below the curry, so its link to the curry is a "served with".
const CURRY = 8;
const EXTRA = 9;
const SPREAD_PARTS = [{ id: MAIN, name: 'Main', varied: true }, { id: CURRY, name: 'Curry', varied: true }, { id: EXTRA, name: 'Extra', varied: false }];
const SPREAD_LIBRARY = libraryOf(
  [OWN(1, 'Rice', MAIN), OWN(31, 'Dal', CURRY), OWN(32, 'Kurma', CURRY), OWN(41, 'Papad', EXTRA), OWN(42, 'Pickle', EXTRA)],
  { parts: SPREAD_PARTS },
);

/** The converted test library's Curry and Extras parts. */
const CASE_CURRY = CASE_PARTS.find((p) => p.legacy === 'curry')!.id;
const CASE_EXTRA = CASE_PARTS.find((p) => p.legacy === 'extra')!.id;

const PART_LINK_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'comes-with-two-sides',
    group: 'Pairings',
    name: 'A Main comes with two different Sides',
    why: 'A dish can own several links: Biryani has two Always "comes with" links, one to Raita and one to Salan, and a meal with Biryani gets both Sides, one from each link. Pulao has none and gets no Side.',
    library: MEAL_LIBRARY,
    rules: () => ['Raita', 'Salan'].map((n) => linkRule(mealOwner('Biryani'), { mode: 'comes', target: { part: SIDE, kind: 'dish' }, values: [MEAL_LIBRARY.dish(n).id] }, MEAL_PARTS)),
    expect: [
      everyPartMeal('Every meal with Biryani has Raita and Salan', holds(MAIN, 1), (s) => holds(SIDE, 11)(s) && holds(SIDE, 12)(s)),
      everyPartMeal('Every meal with Pulao has no Side', holds(MAIN, 2), (s) => partDishes(s, SIDE).length === 0),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'comes-with-meets-a-general-side-rule',
    group: 'Pairings',
    name: 'A Main link to one Side also satisfies "every meal has a Side"',
    why: 'A general rule asks for a Side in every meal and Biryani comes with Raita: a Biryani meal gets Raita and no second Side, because the link already satisfies the general rule; every meal holds exactly one Side.',
    library: MEAL_LIBRARY,
    given: () => [{ name: 'Every meal has a Side', spec: { template: 'require', params: { match: is('part', SIDE), min: 1, strength: 'must' } } }],
    rules: () => [linkRule(mealOwner('Biryani'), { mode: 'comes', target: { part: SIDE, kind: 'dish' }, values: [11] }, MEAL_PARTS)],
    expect: [
      everyPartMeal('Every meal with Biryani has exactly Raita as its Side', holds(MAIN, 1), (s) => partDishes(s, SIDE).join() === '11'),
      everyPartMeal('Every meal has one Side', () => true, (s) => partDishes(s, SIDE).length === 1),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'upward-link-adds-the-extra-with-its-curry',
    group: 'Pairings',
    name: 'An extra that comes with a curry is in every meal with that curry',
    why: 'Papad (an Extra) "comes with" Dal (a Curry): the link points up the parts, so it is stored as "when Dal is in the meal, Papad is added". Papad is in every meal that has Dal and in no other, though Kurma is the other curry in the library. With the default rules on, the planner never planned Dal: on a library with no cap on curries a curry is added like an extra, and it was added alone, so Dal without Papad broke the pair as surely as no Dal broke "Lunch has Dal", no single step improved, and every lunch went without. An added or removed dish that brings something into another part now brings and takes it, as a base does.',
    library: SPREAD_LIBRARY,
    // Dal is for lunch and Kurma for dinner, so some meals have each curry.
    given: () => [
      mealRule({ id: 31, name: 'Dal' }, ['lunch']),
      { name: 'Lunch has Dal', spec: { template: 'require', params: { match: is('id', 31), min: 1, scope: { meals: ['lunch'] }, strength: 'must' } } },
      { name: 'Dinner has a curry', spec: { template: 'require', params: { match: is('part', CURRY), min: 1, scope: { meals: ['dinner'] }, strength: 'must' } } },
    ],
    rules: () => {
      const papad = { id: 41, name: 'Papad', part_id: EXTRA };
      return [linkRule(papad, { mode: bringMode(EXTRA, CURRY, SPREAD_PARTS), target: { part: CURRY, kind: 'dish' }, values: [31] }, SPREAD_PARTS)];
    },
    expect: [
      everyPartMeal('Every meal with Dal has Papad', holds(CURRY, 31), holds(EXTRA, 41)),
      everyPartMeal('Every meal without Dal has no Papad', (s) => !holds(CURRY, 31)(s), (s) => !holds(EXTRA, 41)(s)),
      everyPartMeal('Meals with Kurma and not Dal exist and have no Papad', (s) => holds(CURRY, 32)(s) && !holds(CURRY, 31)(s), (s) => !holds(EXTRA, 41)(s)),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'served-with-a-brought-curry',
    group: 'Pairings',
    name: 'A dish served with a curry follows that curry into the meal',
    why: 'Papad "comes with Sambar" from its own form, a link up the parts stored as "when Sambar is in the meal, Papad is added"; Rice always comes with Sambar. The upgrade turns upward "comes with" links into such links, and the planner had only ever brought a served dish for a base: Sambar, brought by Rice or placed on its own, must bring Papad in turn, or meals would have Sambar and no Papad, or no Sambar (where a curry is added like an extra, it did not: see the case above). Every Rice meal has Sambar and Papad, and Papad is in no meal without Sambar.',
    given: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [lib.dish('Sambar').id] })],
    rules: (lib) => [caseLink(lib.dish('Papad'), { mode: bringMode(CASE_EXTRA, CASE_CURRY, CASE_PARTS), to: 'curry', values: [lib.dish('Sambar').id] })],
    expect: [
      everyMealWith('Rice', ['Sambar', 'Papad']),
      everyMealWith('Sambar', ['Papad']),
      nonePicked('No meal without Sambar has Papad', (s, lib) => !idsOf(s).includes(lib.dish('Sambar').id), (s, lib) => idsOf(s).includes(lib.dish('Papad').id)),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'link-pointing-the-wrong-way-is-named',
    group: 'Pairings',
    name: 'A link that points the wrong way is named and not planned',
    why: 'After the parts are reordered, Raita (a Side) "comes with" Biryani (a Main, now above the Side): a comes link may only bring a part below its owner, so the link is skipped and named as a rule issue instead of being planned, and the plan is the one the library has without it: no Side at all.',
    library: MEAL_LIBRARY,
    rules: () => [linkRule(mealOwner('Raita'), { mode: 'comes', target: { part: MAIN, kind: 'dish' }, values: [1] }, MEAL_PARTS)],
    issues: ['points to Main, which is no longer below Side'],
    expect: [
      // A skipped link plans as if absent, so only the named issue fails this case without its subject.
      ruleIssueNamed('points to Main, which is no longer below Side'),
      everyPartMeal('Every meal has no Side', () => true, (s) => partDishes(s, SIDE).length === 0),
      noHardProblems(),
    ],
  },
];

// ─── A Main/Side/Dessert library with a tag group of its own ─────────────────────

/** A "Spice level" group the user made (id 6, after the four converted groups): Mild 1, Hot 2. */
const SPICE = 6;
const HOT = `${SPICE}:2`;
const SPICE_GROUP: TagGroupRecord = {
  id: SPICE, name: 'Spice level', position: 4, multiple: false, values: [{ id: 1, name: 'Mild' }, { id: 2, name: 'Hot' }], next_value_id: 3, created_at: CREATED,
};
const SPICED = (id: number, name: string, part_id: number, spice?: 1 | 2): ComponentRecord & { part_id: number } => ({
  ...OWN(id, name, part_id), ...(spice && { tags: { [SPICE]: [spice] } }),
});
// Case-only dishes (ids from 900). Three of the seven Sides are Hot, so some breakfast Side is Hot unless a rule steers
// it away; four are Mild, so seven breakfasts can avoid Hot without repeating a Side within two days.
const SPICE_LIBRARY = libraryOf([
  SPICED(900, 'Biryani', MAIN), SPICED(901, 'Pulao', MAIN), SPICED(902, 'Khichdi', MAIN),
  SPICED(910, 'Raita', SIDE, 1), SPICED(911, 'Mirchi Salan', SIDE, 2), SPICED(912, 'Pepper Fry', SIDE, 2),
  SPICED(913, 'Chilli Pickle', SIDE, 2), SPICED(914, 'Cucumber Salad', SIDE, 1), SPICED(915, 'Kosambari', SIDE, 1), SPICED(916, 'Curd', SIDE, 1),
  SPICED(920, 'Kheer', DESSERT), SPICED(921, 'Gulab Jamun', DESSERT),
], { parts: MEAL_PARTS, tagGroups: [SPICE_GROUP] });
const spiceOwner = (name: string) => {
  const d = SPICE_LIBRARY.dish(name) as ComponentRecord & { part_id: number };
  return { id: d.id, name: d.name, part_id: d.part_id };
};
const isHot = (id: number) => SPICE_LIBRARY.dishes.find((d) => d.id === id)?.tags?.[SPICE]?.includes(2) ?? false;
/** The firmest soft strength, "Usually". */
const USUALLY = STRENGTH_COST.usually;

const BREAKFAST_SIDE: CaseRule = { name: 'Breakfast has a Side', spec: { template: 'require', params: { match: is('part', SIDE), min: 1, scope: { meals: ['breakfast'] }, strength: 'must' } } };
const ONE_SIDE: CaseRule = { name: 'At most one Side per meal', spec: { template: 'limit', params: { match: is('part', SIDE), per: 'meal', max: 1, strength: 'must' } } };
const DINNER_DESSERT: CaseRule = { name: 'Dinner has a Dessert', spec: { template: 'require', params: { match: is('part', DESSERT), min: 1, scope: { meals: ['dinner'] }, strength: 'must' } } };
const NO_HOT_BREAKFAST_SIDE: CaseRule = {
  name: 'Avoid Hot Sides at breakfast',
  spec: { template: 'exclude', params: { match: all(is('part', SIDE), is('tags', HOT)), scope: { meals: ['breakfast'] }, strength: 'prefer', cost: USUALLY } },
};
/** The same rule at Sometimes, the softest strength. */
const NO_HOT_BREAKFAST_SIDE_SOMETIMES: CaseRule = {
  name: 'Avoid Hot Sides at breakfast (Sometimes)',
  spec: { template: 'exclude', params: { match: all(is('part', SIDE), is('tags', HOT)), scope: { meals: ['breakfast'] }, strength: 'prefer', cost: STRENGTH_COST.sometimes } },
};
const noHotBreakfastSide = () => everyPartMeal('No breakfast Side is Hot', (s) => s.meal_slot === 'breakfast', (s) => !partDishes(s, SIDE).some(isHot));

const SPICE_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'main-side-dessert-with-spice-level',
    group: 'Pairings',
    name: 'A Main/Side/Dessert library plans with rules on its own parts and its own tag group',
    why: 'Stage 4 acceptance: a library with no converted part or tag group (Main, Side and Dessert, and a "Spice level" group of Mild and Hot) plans with a rule on a part ("Dinner has a Dessert", Always) and a rule on a tag of a group the user made ("Avoid Hot Sides at breakfast": never include them at breakfast, Usually). Every dinner holds one Dessert, no breakfast Side is Hot though three of the seven Sides are, and no hard rule is broken. The Side is capped at one per meal; the case below plans the same rule with no cap.',
    library: SPICE_LIBRARY,
    given: () => [BREAKFAST_SIDE, ONE_SIDE],
    rules: () => [DINNER_DESSERT, NO_HOT_BREAKFAST_SIDE],
    expect: [
      everyPartMeal('Every dinner holds one Dessert', (s) => s.meal_slot === 'dinner', (s) => partDishes(s, DESSERT).length === 1),
      noHotBreakfastSide(),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'avoided-dish-in-an-uncapped-required-part',
    group: 'Pairings',
    name: 'Hot Sides kept out of breakfast at Usually stay out, with no cap on Sides',
    why: 'Found writing the Stage 4 acceptance case: with no "at most one Side per meal" cap, a Side part holds many dishes like the extras, and the search only adds or removes such a dish, never swaps one. Breakfast must have a Side and Hot Sides are kept out of breakfast at Usually: removing the Hot Side alone breaks the must, so the search must first add a Mild Side at a cost and then remove the Hot one. At Usually the cost of the Hot Side is high enough that it does, and no breakfast keeps a Hot Side. (At Sometimes it does not: a breakfast keeps a Hot Side though a Mild one would cost less.)',
    library: SPICE_LIBRARY,
    given: () => [BREAKFAST_SIDE],
    rules: () => [NO_HOT_BREAKFAST_SIDE],
    expect: [noHotBreakfastSide(), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'avoided-dish-in-an-uncapped-part-at-sometimes',
    group: 'Pairings',
    name: 'Hot Sides kept out of breakfast at Sometimes stay out, with no cap on Sides',
    why: 'Found writing the Stage 4 acceptance case: as the case above, with Hot Sides kept out of breakfast at Sometimes (cost 3). The solver has no move that replaces a dish in a part with no cap: such a part holds many dishes like the extras, and the search only adds or removes one, and the final descent changes only one-dish parts. Removing the Hot Side alone breaks "Breakfast has a Side"; adding a Mild one first costs more than Sometimes saves, so no step improves and the search stops on a plateau. In 6 of 8 weeks a breakfast keeps a Hot Side though a Mild one there scores lower (seed 1: Saturday keeps Chilli Pickle at soft 111; Cucumber Salad there scores 110).',
    known: 'The solver has no move that replaces a dish in a part with no cap, so a costly dish stays in a part a rule requires when the cost is below what adding a second dish costs.',
    library: SPICE_LIBRARY,
    given: () => [BREAKFAST_SIDE],
    rules: () => [NO_HOT_BREAKFAST_SIDE_SOMETIMES],
    expect: [noHotBreakfastSide(), noHardProblems()],
  },
  {
    kind: 'plan',
    id: 'two-links-bring-two-sides',
    group: 'Pairings',
    name: 'A Main with two "comes with" links gets both Sides',
    why: 'Stage 4 acceptance, on the Main/Side/Dessert library with a Spice level group: Biryani owns two Always "comes with" links, one to Raita (Mild) and one to Mirchi Salan (Hot). Every meal with Biryani holds both Sides, one from each link, not just the first.',
    library: SPICE_LIBRARY,
    rules: () => ['Raita', 'Mirchi Salan'].map((n) => linkRule(spiceOwner('Biryani'), { mode: 'comes', target: { part: SIDE, kind: 'dish' }, values: [SPICE_LIBRARY.dish(n).id] }, MEAL_PARTS)),
    expect: [
      everyPartMeal('Every meal with Biryani has Raita and Mirchi Salan', holds(MAIN, 900), (s) => holds(SIDE, 910)(s) && holds(SIDE, 911)(s)),
      noHardProblems(),
    ],
  },
];

// ─── Which part decides ──────────────────────────────────────────────────────────

/** A subzi for the case where two links each bring one (id 908, case-only). */
const AVIAL: ComponentRecord = { ...fields(), id: 908, name: 'Avial', componentType: 'subzi' };
const CASE_BASE = CASE_PARTS.find((p) => p.legacy === 'base')!.id;
const CASE_SUBZI = CASE_PARTS.find((p) => p.legacy === 'subzi')!.id;

/** Every meal `where` picks names, among the pairings left out of it, the one that would have brought `dish`. */
function leftOutIn(says: string, where: Pick, dish: (s: PartSlot, lib: CaseLibrary) => number): PlanExpectation {
  return {
    says,
    check: (w) => {
      let n = 0;
      let reported = 0;
      w.parts.forEach((wk, k) => {
        for (const s of wk) {
          if (!where(s, w.lib)) continue;
          n++;
          const id = dish(s, w.lib);
          if (w.suppressed[k].some((j) => j.group.componentId === id && j.group.day === s.day && j.group.meal === s.meal_slot)) reported++;
        }
      });
      return { pass: n > 0 && reported === n, got: `${reported} of ${n} meals report it` };
    },
    highlights: (slot, lib) => where(slot, lib),
  };
}

const PART_ORDER_CASES: RuleCase[] = [
  {
    kind: 'plan',
    id: 'sweep-takes-out-a-brought-curry',
    group: 'Pairings',
    name: 'The clean-up takes out a curry a conditional link brought where it breaks a hard rule',
    why: 'Rice comes with Sambar when the subzi is Beans Poriyal, Sambar always comes with Papad, and no meal with Sambar may hold an extra. The search is blind to a dish only a conditional link brought, so it can leave Sambar where the Papad it brings breaks the hard rule; the clean-up after the search ("sweep") takes such a dish out. The bug: the clean-up never took out a curry, so the Sambar and its hard problem stayed in the week (in 3 of 8 seeds). No week has a hard problem, and every Rice and Beans Poriyal meal without Sambar reports the link as a soft problem.',
    rules: (lib) => [caseLink(lib.dish('Rice'), { mode: 'comes', to: 'curry', values: [dishId(lib, 'Sambar')], when: { subzi: [dishId(lib, 'Beans Poriyal')] } })],
    given: (lib) => [
      SUBZI_AT_EVERY_MEAL,
      caseLink(lib.dish('Sambar'), { mode: 'comes', to: 'extra', values: [dishId(lib, 'Papad')] }),
      { name: 'No extras with Sambar', spec: { template: 'skip_when', params: { when: is('id', dishId(lib, 'Sambar')), skip: [CASE_EXTRA], strength: 'must' } } },
    ],
    expect: [
      noHardProblems(),
      reportedWhereMissing('Every Rice and Beans Poriyal meal without Sambar has a soft problem naming the link, and some has one', allOf(baseIs('Rice'), subziIs('Beans Poriyal')), 'Sambar'),
    ],
  },
  {
    kind: 'plan',
    id: 'two-links-bring-a-subzi',
    group: 'Pairings',
    name: "A base's subzi wins over the subzi its curry is served with",
    why: 'Idli always comes with Avial; Beans Poriyal is served with Sambar (stored on Beans Poriyal as "when Sambar is in the meal, Beans Poriyal is added"); Sambar is served with Idli. A meal holds one subzi and a higher part decides: every Idli meal has Sambar and Avial, and Beans Poriyal\'s link is reported as left out because Avial holds the subzi, never a hard problem. The bug: when the search picked Beans Poriyal for the subzi first, Idli\'s Avial could not take a part another Always link held, and the scorer let Avial\'s link give way to it, so Beans Poriyal held the subzi in 8 of 27 Idli meals.',
    dishes: [AVIAL],
    rules: (lib) => [
      caseLink(lib.dish('Idli'), { mode: 'comes', to: 'subzi', values: [AVIAL.id] }),
      caseLink(lib.dish('Beans Poriyal'), { mode: bringMode(CASE_SUBZI, CASE_CURRY, CASE_PARTS), to: 'curry', values: [dishId(lib, 'Sambar')] }),
    ],
    given: (lib) => [caseLink(lib.dish('Sambar'), { mode: bringMode(CASE_CURRY, CASE_BASE, CASE_PARTS), to: 'base', values: [dishId(lib, 'Idli')] })],
    expect: [
      everyPicked('Every Idli meal has Sambar and Avial', baseIs('Idli'), allOf(curryIs('Sambar'), subziIs('Avial'))),
      leftOutIn('Every Idli meal reports Beans Poriyal\'s link as left out', baseIs('Idli'), (_s, lib) => dishId(lib, 'Beans Poriyal')),
      noHardProblems(),
    ],
  },
  {
    kind: 'plan',
    id: 'locked-lower-subzi-breaks-the-higher-link',
    group: 'Locks and picks',
    name: "A locked subzi served with the curry breaks the base's Always subzi",
    why: 'Idli always comes with Avial; Beans Poriyal is served with Sambar; Sambar is served with Idli; Monday lunch is locked to Idli, Sambar and Beans Poriyal. The lock keeps Beans Poriyal, and since a higher part decides, Idli\'s Always link to Avial does not give way to the Beans Poriyal its curry brought: every week has a hard problem in that meal naming Idli\'s link, where the scorer used to report it as merely left out.',
    dishes: [AVIAL],
    rules: (lib) => [caseLink(lib.dish('Idli'), { mode: 'comes', to: 'subzi', values: [AVIAL.id] })],
    given: (lib) => [
      caseLink(lib.dish('Beans Poriyal'), { mode: bringMode(CASE_SUBZI, CASE_CURRY, CASE_PARTS), to: 'curry', values: [dishId(lib, 'Sambar')] }),
      caseLink(lib.dish('Sambar'), { mode: bringMode(CASE_CURRY, CASE_BASE, CASE_PARTS), to: 'base', values: [dishId(lib, 'Idli')] }),
    ],
    pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Idli').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Sambar').id], [TEST_LIBRARY.partId('Subzi')]: [TEST_LIBRARY.dish('Beans Poriyal').id] } },
    expect: [
      mondayLunchHas('Beans Poriyal', true),
      {
        says: "Every week has a hard problem at Monday lunch naming Idli's Always link to Avial",
        check: (w) => {
          const k = w.hard.filter((hs) => hs.some((j) => j.ruleId === OWN_RULE_ID && j.group.componentId === AVIAL.id && j.group.day === 'monday' && j.group.meal === 'lunch')).length;
          return { pass: k === w.parts.length, got: `${k} of ${w.parts.length} weeks` };
        },
        highlights: (slot) => slot.day === 'monday' && slot.meal_slot === 'lunch',
      },
    ],
  },
  {
    kind: 'plan',
    id: 'locked-lower-subzi-meets-a-conditional-higher-link',
    group: 'Locks and picks',
    name: "A locked subzi served with the curry only dents the base's conditional Always subzi",
    why: 'Idli always comes with Avial when the curry is Sambar; Beans Poriyal is served with Sambar; Sambar is served with Idli; Monday lunch is locked to Idli, Sambar and Beans Poriyal. The higher-part rule that makes a missing Avial hard where a lower part\'s dish holds the subzi covers only unconditional links: a link waiting on the curry is never hard, so the lock keeps Beans Poriyal and Idli\'s link to Avial is a soft problem in that meal, in every week. The bug it guards: making the higher-part check hard for a conditional link as well, which would break a hard rule over a link that only applies sometimes.',
    dishes: [AVIAL],
    rules: (lib) => [caseLink(lib.dish('Idli'), { mode: 'comes', to: 'subzi', values: [AVIAL.id], when: { curry: [dishId(lib, 'Sambar')] } })],
    given: (lib) => [
      caseLink(lib.dish('Beans Poriyal'), { mode: bringMode(CASE_SUBZI, CASE_CURRY, CASE_PARTS), to: 'curry', values: [dishId(lib, 'Sambar')] }),
      caseLink(lib.dish('Sambar'), { mode: bringMode(CASE_CURRY, CASE_BASE, CASE_PARTS), to: 'base', values: [dishId(lib, 'Idli')] }),
    ],
    pins: { 'monday-lunch': { [TEST_LIBRARY.partId('Base')]: [TEST_LIBRARY.dish('Idli').id], [TEST_LIBRARY.partId('Curry')]: [TEST_LIBRARY.dish('Sambar').id], [TEST_LIBRARY.partId('Subzi')]: [TEST_LIBRARY.dish('Beans Poriyal').id] } },
    expect: [
      mondayLunchHas('Beans Poriyal', true),
      {
        says: "Every week has a soft problem at Monday lunch naming Idli's link to Avial, and no hard problem",
        check: (w) => {
          const at = (j: { ruleId?: unknown; group: { componentId?: number; day?: string; meal?: string } }) => j.ruleId === OWN_RULE_ID && j.group.componentId === AVIAL.id && j.group.day === 'monday' && j.group.meal === 'lunch';
          const k = w.soft.filter((ss, i) => ss.some(at) && !w.hard[i].length).length;
          return { pass: k === w.parts.length, got: `${k} of ${w.parts.length} weeks` };
        },
        highlights: (slot) => slot.day === 'monday' && slot.meal_slot === 'lunch',
      },
    ],
  },
];

export const COMES_WITH_CASES: RuleCase[] = [...PAIRING_CASES, ...conditionalCases(), ...PART_LINK_CASES, ...SPICE_CASES, ...PART_ORDER_CASES];
