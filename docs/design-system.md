# Design system

## Colour

Colours are tokens in `src/app/globals.css`. Each is named for what it means, not for its hue, and is a Tailwind class
(`bg-lunch`, `text-warning-ink`). Components use those, or a shared component that does.

### Tokens

| Token | For |
|---|---|
| `background` | The page |
| `card`, `popover` | What sits on the page: the nav, controls, menus |
| `muted`, `secondary` | Quiet fills: tab lists, neutral badges |
| `muted-foreground` | Secondary text. Readable on every fill here |
| `border` / `input` | Dividers and card edges / the edge of something you can operate (3:1) |
| `primary` | The brand yellow, **as a fill only**: the one main action, what is selected, today |
| `primary-strong` | The brand where yellow is too faint: links, switches, selected edges, the current page |
| `accent` | A soft yellow: hover, the current page, a chosen card |
| `destructive` | Deleting, and errors |
| `warning`, `success`, `info` | Something to look at / it worked / good to know |
| `breakfast`, `lunch`, `dinner` | The meal, wherever it is shown |

Status and meal colours come as a set: the name alone is a soft fill, `-line` its edge, `-ink` text and icons on it. Meals also
have `-strong`, a deeper fill for locked dishes and the meal's name.

### Where to get them

- **Status**: `<Alert variant="warning">` and `<Badge variant="warning">` (also `success`, `info`).
- **Meals**: `MEAL_SLOTS` in `src/lib/meal-slots.ts` has each meal's name and classes.
- **Where CSS variables do not reach** (the exported picture, `manifest.ts`, the browser's bars): `TOKEN_HEX` in `src/lib/token-hex.ts`.

### Rules

- One `default` (yellow) button for a view's main action. The others are `outline` or `ghost`.
- Colour never says something alone: a locked dish also has its lock, a broken rule its words.
- Text is at least 4.5:1 against its fill, and controls and icons 3:1.

`src/app/design-tokens.test.ts` checks the contrast, that `TOKEN_HEX` matches the tokens, and that no component uses a palette
shade or a colour value. To change a colour, change its token, then the hex value if the test asks for it.

### Dark mode

Nothing turns it on. The `.dark` values in `globals.css` cover the shadcn tokens only; the strong brand, status and meal tokens
need values there first.

## Building a page

Three layers, each made of the one before. Look for what you need from the top down, before writing markup.

### Templates: `src/components/templates`

| Template | For |
|---|---|
| `PageTemplate` | Any page: title, line about it, actions, then its blocks. `width="narrow"` for one that is read or filled in |
| `WeekPageTemplate` | A page about one week, with the week at the top |
| `SideSheetTemplate` | A task beside the page. The title stays in view and the rest scrolls |

Keep a template mounted while its content loads, and put the loading text inside it. Swapping it for another takes the focus away from
the button that was just pressed.

The app's frame has the page's `<main>`, so a page does not add one.

### Patterns: `src/components/patterns`

| Pattern | For |
|---|---|
| `PageHeader` | The title row; `PageTemplate` draws it |
| `Section` | A titled block. `size="small"` for one of many; `icon` beside the title |
| `Panel` | A white card. `divided` for a list of rows, `asChild` to draw it as a `<ul>` or a button |
| `EmptyState` | Nothing here yet: what is missing and how to get it |
| `Notice` | A message about the page, with `dismiss` when it can be put away |
| `ConfirmDelete` | Asking before a delete, in place |
| `IconAction` | A button that is only an icon, with its tooltip |
| `ErrorText` | What went wrong, beside what it is about. Give it a message that may be missing |

### Basics: `src/components/ui`

The shadcn components: buttons, inputs, badges and the like.
