import { is } from '@/planner';
import { exclusionRule, mealRule } from '@/rules';
import { neverAt, noHardProblems, plannedAtLeast, plannedBetween, ruleIssueNamed } from '../expect';
import type { CaseRule, RuleCase } from '../types';

export const CURRY_AT_EVERY_MEAL: CaseRule = {
  name: 'A curry at every meal',
  spec: { template: 'require', params: { match: is('componentType', 'curry'), min: 1, strength: 'must' } },
};

export const DAYS_MEALS_CASES: RuleCase[] = [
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
