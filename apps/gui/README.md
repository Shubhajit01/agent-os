# Agent OS GUI

The browser app that the daemon serves on `127.0.0.1` (see [docs/gui.md](../../docs/gui.md)).
Solid 2, `@solidjs/router` 2, `@ui-sdk/solid` (beta, exact pin), Tailwind CSS 4 and Vite.

## Run it

```sh
bun run --cwd apps/gui build                         # makes apps/gui/dist
AGENT_OS_GUI_FILES=$PWD/apps/gui/dist agent-os daemon start
```

Then run `agent-os open`.

## Folders

Feature folders, as in [bulletproof-react](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md),
adapted to Solid. Code flows one way: `ui/`, then other shared code, then features, then
`app/`.

| Folder                | Holds                                                               |
| --------------------- | ------------------------------------------------------------------- |
| `app/`                | The app: `app.tsx`, `router.tsx`, `layout/` (sidebar), `routes/`    |
| `features/<feature>/` | One feature: `api/`, `components/`, `stores/`, `utils/` when needed |
| `ui/`                 | The design system: buttons, tabs, inputs, dialogs (see below)       |
| `components/`         | Shared components that know Agent OS (project icon, project tabs)   |
| `lib/`                | Shared code set up for the app (`daemon-client.ts`)                 |
| `assets/`             | Static data (Solar icon drawings)                                   |
| `styles/`             | `app.css`: Tailwind and the theme                                   |
| `../gallery/`         | A page with every part of the design system, for people and tests   |
| `../e2e/`             | Playwright tests: build the app, start a daemon, open Chromium      |

Rules (lint checks the first four, see [lint/README.md](../../lint/README.md)):

- File and folder names are kebab-case: `sidebar-project-list.tsx`.
- A feature never imports another feature. `app/` puts features together.
- Shared code (`components/`, `lib/`, `assets/`) never imports a feature or `app/`.
- An import is `./x`, `../x` inside the same folder or feature, or `@/...` (the `src` folder).
- No barrel `index.ts` files: import the file itself.
- A component does not call `createSignal` or reach the daemon itself. It uses a named function
  that owns the signal and says what it holds, such as `createConnectionStore` (in `stores/`) or
  `createProjectList` (in `api/`). The daemon client comes from `useDaemonClient()`.

## Design system

`src/ui/` holds the parts that every screen uses. Each part takes its behavior (keyboard, focus,
ARIA) from UI SDK and its looks from `cva` variants. See them all with
`bun run --cwd apps/gui gallery`.

| The user needs to                     | Part                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Run an action, or go to a page        | `Button`, `IconButton`, `ButtonLink`                                     |
| Read a list, one row each             | `ListRow`; a link with `href`                                            |
| Open or choose a row of a list        | `RowButton`                                                              |
| Write one line                        | `Input` in a `Field` with `FieldLabel`, `FieldDescription`, `FieldError` |
| Write a message                       | `Composer`                                                               |
| Pick one of a few                     | `RadioGroup` (`RadioOption`, `RadioSwatch`, `RadioTile`)                 |
| Pick one of two or three, in a row    | `SegmentedControl`                                                       |
| Pick one from a long list             | `Select`                                                                 |
| Turn a setting on or off              | `Switch`                                                                 |
| Set a small number                    | `NumberStepper`                                                          |
| Change what a list shows              | `Tabs`                                                                   |
| Do one task over the page             | `Dialog`                                                                 |
| Fold a group of a list                | `CollapsibleGroup`                                                       |
| See a status or a problem             | `StatusPill`, `StatusDot`, `AlertText`                                   |
| Know that content loads, or is absent | `Skeleton` in a `LoadingPlaceholder`, `EmptyState`                       |
| Know where they are                   | `PageHeader`, `SectionHeading`                                           |

Rules (lint checks the first three):

- A screen has no native `<button>`, `<input>`, `<select>`, `<textarea>` or `<dialog>`.
- Only `ui/` imports `@ui-sdk/*` and `class-variance-authority`. A screen uses a part from `@/ui/`.
- `ui/` knows nothing about Agent OS: no domain types, no daemon, no feature.
- A new look is a new variant in the part, not classes from the caller. A `class` prop is only for the
  place of the part in the layout.
- Before you make a part, look for it in UI SDK (`node_modules/@ui-sdk/solid/docs/README.md`).
- A new part or variant goes on the gallery page, and its behavior in
  `e2e/design-system-gallery.test.ts`.

### UI SDK parts to add next

UI SDK has more than basic controls. Add one of these when its screen is built, in this order:

| Part                                            | Where it helps                                                                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Button that waits (`onClick` returns a promise) | Every save: the button blocks a second press and says "Saving" by itself. The screens keep a `Saving` state by hand today. |
| Toast                                           | "Saved", or "Not saved" with "Try again", wherever the user is on a long page.                                             |
| Alert Dialog                                    | Forget a project, disconnect the forge: say what is lost. Now a second press on the same button is the check.              |
| Scroll Area with `stickToEnd`                   | The chat and the live log: follow new text, and stop when the user scrolls up.                                             |
| Command and Shortcuts                           | Ctrl+K: go to a requirement, a task or a page.                                                                             |
| Tooltip                                         | Icon buttons. Now they use `title`, which the keyboard does not show.                                                      |
| Timeline, Stepper                               | Activity and Setup: arrow keys between the entries or steps.                                                               |
| Trigger Menu                                    | `@file` and `/command` in the message box.                                                                                 |
| Waterfall                                       | How long each task attempt, review and check took.                                                                         |
| `createAgent` (WebMCP)                          | A coding agent uses the GUI through named tools. Needs a decision on permissions first.                                    |

## Styles

Tailwind classes in the components. `styles/app.css` keeps Tailwind's spacing, sizes and grid, and
adds only our fonts (Geist, Geist Mono), our colors (`brand`, `line`, `running`, `project-*`), and
removes the font weights above 600, so `font-bold` and heavier do not exist.

## Docs for agents

Solid 2, `@ui-sdk/solid` and Tailwind 4 are newer than most training data. Read the skills in
[.claude/skills](../../.claude/skills) (`solid-2.0`, `solid-2.0-cheatsheet`, `ui-sdk`) before
you write a component. The design rules are in
[docs/plans/local-gui.md](../../docs/plans/local-gui.md).
