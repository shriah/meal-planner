# Setup asks for the cuisines first

Date: 2027-01-01. The owner's ask: make the first run general; Indian questions are fine, but only for somebody who said they cook Indian food.

## What a new person sees

1. **What do you cook?** Chinese, Indian, Italian, Mexican, Middle Eastern, simple home cooking, any number of them, or only their own dishes (an empty library). Nothing is chosen for them.
2. **What do you eat?** No answer is chosen, and one is needed. Nobody is taken for a vegetarian, and nobody gets meat by pressing Next.
3. Their meals, how often meat and fish, which cuisine or region to lean to (only where there is more than one), dishes never wanted, a review with a trial week. Indian categories, sides and
   regions show only when Indian was chosen.

Skipping gives simple home cooking, or the cuisines chosen so far, with a rule "No meat, fish or egg" unless the diet was answered.

## Decisions

- **A cuisine is a data file.** Parts, categories with their usual meals and wording, dishes with ingredients and tags, aisles. See "Cuisines" in `docs/architecture.md`.
- **Nothing is stored until setup ends.** The library is worked out in memory and written with the answers in one transaction. The alternative, creating it at the first answer, needs deletions when
  somebody goes back, and deleting is what this app must never do by itself.
- **Main and Side** for every cuisine but Indian. Five shared categories, so a mix of three does not have fifteen.
- **Adding later only adds.** "Do you cook anything else?" offers cuisines the library was not given. A library remembers what it was given, not what it still holds, so deleted dishes stay deleted.
- **No database version.** `app_state.cuisines` is optional; absent means Indian.
- **Sync.** A library nobody answered setup for (waiting, skipped, or empty by choice) gives way to an account's planner. One made from answers is somebody's work, whichever cuisine it holds.
- **Diet tags are strict.** Parmesan is always made with animal rennet, so the vegetarian kind is named, as are other cheeses, noodles and wrappers without egg, tortillas without lard. `vegan` is said only when no
  ingredient usually holds milk, egg or honey.

## Left out

A vegan or halal diet question, regions within the new cuisines, removing a cuisine again, and amounts for ingredients.
