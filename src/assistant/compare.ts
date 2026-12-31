// Before-and-after sample week: plans with and without a draft rule, same seed and pins.
import { compileMatcher, type Matcher, type MealChoices, type WeekPartPins } from '@/planner';
import { matcherOverParts, matchesDish, parseSpec, rulePartsOf, type RuleSpecInput } from '@/rules';
import { COMPARE_SEED, compareRuleSets } from '@/services/compare-rules';
import { DRAFT_RULE_ID, runPlanning } from '@/services/planning';
import type { PlanningInput } from '@/services/plan-generation';
import type { CompareFn } from './types';

export { COMPARE_SEED };

export function makeCompare(data: PlanningInput, pins?: WeekPartPins, run = runPlanning, meals?: MealChoices): CompareFn {
  return async (spec: RuleSpecInput, name: string) => {
    const input = { library: data.library, categories: data.categories, rules: data.rules, parts: data.parts };
    const draft = { id: DRAFT_RULE_ID, name, spec, enabled: true, created_at: '' };

    const parsed = parseSpec(spec);
    const match = parsed.ok && 'match' in parsed.spec.params ? (parsed.spec.params.match as Matcher) : undefined;
    // A rule still naming a component type touches the dishes of the part planning reads it as.
    const test = match ? compileMatcher(matcherOverParts(match, rulePartsOf(data.parts))) : undefined;
    const library = new Map(data.library.map((c) => [c.id, c]));
    const touches = (id: number) => {
      const c = library.get(id);
      return !!(test && c && matchesDish(test, c));
    };

    return compareRuleSets(input, [...input.rules, draft], { seed: COMPARE_SEED, pins, ...(meals && { meals }), touches }, run);
  };
}
