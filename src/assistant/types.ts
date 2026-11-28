// Shared shapes for assistant tools. CompareFn is implemented in a later task.
import type { Meal } from '@/planner';
import type { DishLink, Draft, RuleSpecInput } from '@/rules';
import type { PlanProblem } from '@/services/plan-generation';
import type { ComponentRecord } from '@/types/component';
import type { DayOfWeek, WeeklyPlan } from '@/types/plan';
import type { AssistantData } from './retrieve';

export type SlotChange = { day: DayOfWeek; meal: Meal; before: string; after: string; touchedByRule: boolean };

export type Comparison = {
  before: WeeklyPlan;
  after: WeeklyPlan;
  changes: SlotChange[];
  identical: boolean;
  worse: boolean;
  newHardProblems: PlanProblem[];
};

export type CompareFn = (spec: RuleSpecInput, name: string) => Promise<Comparison>;

/**
 * A drafted dish: its part, category and tags (`part_id`, `category_id`, `tags`), and for a dish of a converted part the
 * old fields they derive, which the dish form still reads.
 */
export type DishDraft = Partial<ComponentRecord> & { name: string; part_id: number };

export type AssistantEffect =
  | { kind: 'rule-draft'; draft: Draft }
  | { kind: 'dish-draft'; draft: DishDraft; links?: DishLink[] }
  | { kind: 'dish-links'; dishId: number; dishName: string; links: DishLink[] }
  | { kind: 'comparison'; comparison: Comparison };

export interface ToolContext {
  data: AssistantData;
  compare: CompareFn;
}
