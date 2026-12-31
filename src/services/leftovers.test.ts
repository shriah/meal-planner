import { describe, expect, it } from 'vitest';
import type { MealKey, PlanSlot, WeeklyPlan } from '@/types/plan';
import { eatenAgainAt, heldByLeftovers, laterMeals, leftoverDishes, leftoversOf, markLeftovers, settleLeftovers } from './leftovers';

const CURRY = 2;
const [SAMBAR, DAL] = [20, 21];
const slot = (key: MealKey, curries: number[], leftovers?: Record<number, MealKey>): PlanSlot => {
  const [day, meal_slot] = key.split('-') as [PlanSlot['day'], PlanSlot['meal_slot']];
  return { day, meal_slot, parts: { 1: [1], [CURRY]: curries }, ...(leftovers && { leftovers }) };
};
const plan = (...slots: PlanSlot[]): WeeklyPlan => ({ slots });
const twice = plan(
  slot('tuesday-lunch', [SAMBAR]), slot('tuesday-dinner', [SAMBAR], { [SAMBAR]: 'tuesday-lunch' }),
  slot('wednesday-lunch', [SAMBAR], { [SAMBAR]: 'tuesday-lunch' }), slot('thursday-lunch', [DAL]),
);
const change = (p: WeeklyPlan, ...slots: PlanSlot[]) =>
  plan(...p.slots.map((s) => slots.find((n) => n.day === s.day && n.meal_slot === s.meal_slot) ?? s));

describe('settleLeftovers', () => {
  it('leaves a plan that holds together as it is', () => {
    expect(settleLeftovers(twice)).toBe(twice);
  });

  it('makes the next meal with the dish the one it is cooked for when it left its own', () => {
    const settled = settleLeftovers(change(twice, slot('tuesday-lunch', [DAL])));
    expect(leftoversOf(settled)).toEqual({ 'wednesday-lunch': { [SAMBAR]: 'tuesday-dinner' } });
    expect(settled.slots[1]).not.toHaveProperty('leftovers');
    expect(settled.slots[3]).toBe(twice.slots[3]);
  });

  it('drops a leftover whose dish left its meal, and keeps the others', () => {
    expect(leftoversOf(settleLeftovers(change(twice, slot('tuesday-dinner', [DAL], { [SAMBAR]: 'tuesday-lunch' })))))
      .toEqual({ 'wednesday-lunch': { [SAMBAR]: 'tuesday-lunch' } });
  });

  it('does not take a leftover cooked later than it is eaten, or never, or in a meal that is not there', () => {
    expect(leftoversOf(settleLeftovers(plan(slot('monday-lunch', [SAMBAR], { [SAMBAR]: 'tuesday-lunch' }), slot('tuesday-lunch', [SAMBAR]))))).toEqual({});
    expect(leftoversOf(settleLeftovers(plan(slot('monday-lunch', [SAMBAR], { [SAMBAR]: 'monday-breakfast' }))))).toEqual({});
  });

  it('reads the week in its own order, whatever order the meals are stored in', () => {
    const shuffled = plan(...[...change(twice, slot('tuesday-lunch', [DAL])).slots].reverse());
    expect(leftoversOf(settleLeftovers(shuffled))).toEqual({ 'wednesday-lunch': { [SAMBAR]: 'tuesday-dinner' } });
  });
});

it('markLeftovers puts them back only where the dish still is', () => {
  const planned = plan(slot('tuesday-lunch', [SAMBAR]), slot('tuesday-dinner', [DAL]), slot('wednesday-lunch', [SAMBAR]));
  expect(leftoversOf(markLeftovers(planned, leftoversOf(twice)))).toEqual({ 'wednesday-lunch': { [SAMBAR]: 'tuesday-lunch' } });
});

it('holds each leftover and the dish it comes from', () => {
  expect(heldByLeftovers(twice)).toEqual({ 'tuesday-lunch': [SAMBAR], 'tuesday-dinner': [SAMBAR], 'wednesday-lunch': [SAMBAR] });
  expect(leftoverDishes(leftoversOf(twice))).toEqual({ 'tuesday-dinner': [SAMBAR], 'wednesday-lunch': [SAMBAR] });
  expect(eatenAgainAt(twice, 'tuesday-lunch', SAMBAR)).toEqual(['tuesday-dinner', 'wednesday-lunch']);
});

describe('laterMeals', () => {
  const week = plan(
    slot('wednesday-dinner', [DAL]), slot('monday-lunch', [DAL]), slot('tuesday-lunch', [SAMBAR]), slot('tuesday-dinner', [DAL]),
    { ...slot('wednesday-breakfast', []), skipped: true }, slot('wednesday-lunch', []),
    slot('thursday-lunch', [SAMBAR]), slot('friday-lunch', [SAMBAR], { [SAMBAR]: 'tuesday-lunch' }),
  );

  it('offers the later meals, nearest first, with what each would lose', () => {
    expect(laterMeals(week, { 'wednesday-dinner': [DAL], 'tuesday-dinner': [1] }, 'tuesday-lunch', SAMBAR, CURRY, true)).toEqual([
      { key: 'tuesday-dinner', replaces: DAL },
      { key: 'wednesday-breakfast', blocked: { why: 'skipped' } },
      { key: 'wednesday-lunch' },
      { key: 'wednesday-dinner', blocked: { why: 'locked', dish: DAL } },
      { key: 'thursday-lunch', planned: true },
      { key: 'friday-lunch', blocked: { why: 'already' } },
    ]);
  });

  it('a part that holds many dishes takes it beside a locked one', () => {
    expect(laterMeals(week, { 'wednesday-dinner': [DAL] }, 'wednesday-lunch', SAMBAR, CURRY, false)[0]).toEqual({ key: 'wednesday-dinner' });
  });
});
