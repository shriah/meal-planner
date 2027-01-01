import { chinese } from './chinese';
import { everyday } from './everyday';
import { indian } from './indian';
import { italian } from './italian';
import { mexican } from './mexican';
import { middleEastern } from './middle-eastern';
import { ownDishes } from './own-dishes';
import type { Cuisine } from './types';

/** Every cuisine guided setup offers, in the order it offers them. */
export const CUISINES: readonly Cuisine[] = [chinese, indian, italian, mexican, middleEastern, everyday, ownDishes];

/** What every library made before cuisines were chosen was given. */
export const FIRST_CUISINES: readonly string[] = [indian.id];
/** What a library gets whose owner turned setup down before choosing. */
export const CUISINES_WHEN_SKIPPED: readonly string[] = CUISINES.filter((c) => c.whenSkipped).map((c) => c.id);

export const cuisinesOf = (ids: readonly string[]): Cuisine[] => CUISINES.filter((c) => ids.includes(c.id));

export type { Cuisine, CuisineCategory, CuisineDish, CuisinePart } from './types';
