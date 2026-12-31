// Public API of the planner: a headless constraint-optimisation engine for weekly meal plans.
export {
  DAYS, MEALS, ROLES, SLOT_COUNT, slotIndex, slotDay, slotMeal, emptyPlan,
  type Day, type Meal, type Role, type ComponentLike, type PlannerPart, type Assignment, type SlotState, type PlanState,
  type Pins, type MealChoices, type LeftoverDishes, type PartSlot, type PartPins, type WeekPartPins,
} from './types';
export {
  all, any, not, is, oneOf, TRUE, isLeaf, compileMatcher, matcherFields, MatcherSchema, FIELDS, FIELD_KEYS, OPS_BY_KIND,
  type Matcher, type Leaf, type FieldKey, type FieldKind, type FieldValues, type MatchFn,
} from './matcher';
export {
  ConstraintSchema, timeOf, byComponent,
  type Constraint, type CountConstraint, type PreferConstraint, type PairConstraint, type RuleLevel, type GroupBy, type TimeGroup, type Bounds, type Origin,
} from './constraints';
export {
  capped, cappedPart, skippedSlots, compileModel, score, compareScore, explain, groupText, bringsWith, mealBrings, partPosition, slotPairs, UNKNOWN_COMPONENT,
  type CompiledModel, type SlotPair, type Brings, type Want, type Score, type ScoreResult, type Justification, type GroupKey, type BoundKind, type ExplainNames,
} from './scorer';
export { builtinConstraints } from './builtins';
export {
  searchBudget, BUDGET_BASE, BUDGET_PER_DISH, BUDGET_PER_PAIR, BUDGET_MIN, BUDGET_MAX, BUDGET_PLATEAU, type SearchBudget,
} from './budget';
export { solve, SAFETY_CAP_MS, clonePlan, chooseCandidate, candidateWeight, broughtScore, compareBrought, type BroughtScore, type SolveOptions, type SolveResult, type StopReason } from './solver';
export { mulberry32 } from './rng';
export {
  buildModel, planWeek, toPartSlots, fromPartSlots, InvalidConstraintError,
  type ModelInput, type PlanResult,
} from './plan';
