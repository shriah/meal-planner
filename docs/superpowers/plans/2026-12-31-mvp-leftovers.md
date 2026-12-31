# MVP track G: leftovers

Cook once, eat twice: a dish of one meal is planned again for a later meal of the same week.

## What a user can do

- **"Again" on a dish** of the plan board opens a sheet with the later meals of the week, the nearest first, each saying what the dish would replace. One
  tap plans it.
- The later meal shows the dish with "Left over from Tue lunch"; the meal it was cooked for shows "Again Tue dinner".
- **"Remove"** on the leftover takes it out and plans its place in the meal again.
- The image says "Sambar (leftover)", the assistant reads "Sambar (left over from Tuesday lunch)", and the shopping list buys for one cooking.

## The one behaviour

**Planning again never moves a leftover or the dish it comes from.** Both are held like locked dishes until the leftover is removed. Nothing is written to
the locks: what is held follows from the plan (`leftovers`), so unlocking a dish or a day does not lose it.

**A change by hand always wins, and a leftover is never left without its cooking.** When the meal it was cooked for no longer has the dish (swapped out, or the
meal skipped), the next meal with it becomes the one it is cooked for, and any later ones are left over from that. One function,
`settleLeftovers`, says this for every path that changes a plan.

| Change | Result |
|---|---|
| Regenerate, or another dish picked in either meal | both stay |
| Leftover swapped out, or its meal skipped | that leftover is gone; the cooked dish is free again |
| Cooked dish swapped out, or its meal skipped | the next meal with it cooks it |
| Lock or unlock | no effect on the leftover. A leftover has no lock of its own; Lock Day leaves it out |
| Dish deleted from the library | shown as "Removed dish" like any other, and gone at the next Regenerate |
| A rule that skips either meal, added later | the meal stays, as with a locked dish |

## Where it may go

- A part that holds one dish: it takes the place of the dish there. Other parts: it joins them.
- Not offered: a skipped meal, a meal whose dish in that place is locked, a meal that has it as a leftover already. Each is listed with the reason.
- A meal that already has the dish planned fresh: that one becomes the leftover, and nothing is replaced.
- The rest of the meal is planned as after a pick by hand (`replanMeal`): what the dish brings comes with it, other dishes stay, and a leftover in the first
  part frees the unlocked rest.
- "Again" for a leftover is always counted from the meal it was cooked for, so there are no chains.

## Rules

A count over **one meal** says what the meal holds: a leftover counts like any dish. A count over **several meals** (a day, some days, the week):

- its **maximum** says how often a dish is made, so leftovers are not counted;
- except a maximum of **none**, which says what may not be eaten at all, so they are;
- its **minimum** is met by a leftover, which is eaten like any dish.

Pairings and preferences are per meal and unchanged. The scorer reads this from the shape of the constraint, never from a rule's name or type.
A leftover is fixed before the search and only changes how it is counted, so planning stays deterministic per seed.

## Files

Planner: `types`, `plan`, `scorer`. Services: `leftovers` (new), `pins`, `plan-generation`, `compare-rules`. Store: `plan-store`. Board: `PlanComponentRow`,
`MealCell`, `PlanBoard`, `DayColumnHeader`, `HaveAgainSheet` (new). Assistant: `tools`, `compare`. Rule cases: `types`, `run`, `variety`.

No Dexie upgrade: `PlanSlot.leftovers` is optional and already in the snapshot's schema.

## Tests

Rule cases for each line under Rules; planner, `leftovers` and `pins` unit tests; a store test per row of the table; component tests; the shopping list,
assistant and snapshot with a plan the store made; a browser check at 390 px and at desktop width.

## Left out

Rules that make leftovers by themselves, amounts, and leftovers carried into the next week. Also: showing in the sheet which rules a meal would break (the
board says so once planned), and putting back the exact dish a leftover replaced ("Remove" plans that place again).
