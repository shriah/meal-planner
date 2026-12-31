# MVP track F: ingredients and the shopping list

Outcome: a planned week can be taken to the market. Branch `mvp/shopping`.

## Behaviour

- **Dish form.** An Ingredients field: names as chips, one text box. Enter, a comma, "Add" or a suggestion adds a name;
  text still in the box is added on Save. Suggestions are names already in use. A name typed in another case or spacing
  takes the spelling already in use.
- **/shopping**, linked from the navigation, for the week the plan board shows, with the board's week arrows. Each
  ingredient once, with the dishes it is for, in shop groups. Things usually at home (oil, common spices) sit apart,
  collapsed. Unknown names go under Other; any line can be moved to another group, which is remembered.
- Tick off, add a line of your own, share as text, copy as text. Shared text holds what is not ticked yet.
- Dishes without ingredients are named, each linking to its form. A week without dishes says how to plan one.

## Design

- **Names compare by key** (`ingredientKey`: no spaces, lower case). Dishes keep plain names, as typed in the shared field.
- **A group is stored data**: table `ingredients` (`key`, `name`, `group`), one row per ingredient whose group is known.
  The groups themselves are a fixed list (`SHOP_GROUPS`); "Usually at home" is one of them, so moving a line there or out
  is the same action as any other move.
- **A week's list** is not stored. It is worked out from the plan, the dishes and the groups. Table `shopping_lists`
  (by `week_start`) holds only what the person did: ticked keys and own lines.
- **Dexie v31** adds both tables, the starter groups, and ingredients for dishes that have none and still carry a starter
  dish's name. The first-run seed uses the same function (`withStarterIngredients`).
- This week's plan is read from `active_plan`, other weeks from `saved_plans`, as the board does.

## Decisions

- A tick belongs to the ingredient, not the dish: there are no amounts, so ticked means "I have it". It survives planning
  the week again. If the ingredient leaves the plan the tick waits, unseen, and shows again if it returns.
- Own lines and ingredients share one list: an own "Milk" stands under Dairy, and never twice. An own line is never put in
  the collapsed group, because the person asked for it.
- Starter dishes that are bought as they are (plain rice, papad, pickle, curd) have one or two ingredients, not three.
- Salt is known as a staple but not listed on starter dishes: nearly every dish needs it.
- A skipped meal is ignored; a dish in `leftovers` is not counted for that meal.
- An empty ingredient list counts as "nobody has said", so the dish is named as missing.

## Tests

Pure list and text (skipped, leftovers, merging, groups, own lines, missing dishes); starter data (every starter dish,
one spelling, every name grouped, vegan and vegetarian dishes hold nothing they should not); v30 to v31 upgrade; seed;
dish form in both load orders and a save with no edits; the page over a real database; share and copy.

## Left out

Amounts, units, prices, aliases (okra and bhindi are two names), editing the group list, ingredients in rules or the
assistant, renaming an ingredient everywhere.
