import { DAYS } from '@/planner';
import { firstInPart } from '../expect';
import type { RuleCase } from '../types';

export const VARIETY_CASES: RuleCase[] = [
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
