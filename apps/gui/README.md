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

| Folder                | Holds                                                                    |
| --------------------- | ------------------------------------------------------------------------ |
| `app/`                | The app: `app.tsx`, `router.tsx`, `layout/` (sidebar), `routes/`         |
| `features/<feature>/` | One feature: `api/`, `components/`, `stores/`, `utils/` when needed      |
| `ui/`                 | The design system: buttons, tabs, inputs, dialogs (see below)            |
| `components/`         | Shared components that know Agent OS (project icon, project look picker) |
| `lib/`                | Shared code set up for the app (`daemon-client.ts`)                      |
| `assets/`             | Static data (Solar icon drawings)                                        |
| `styles/`             | `app.css`: Tailwind and the theme                                        |
| `../gallery/`         | A page with every part of the design system, for people and tests        |
| `../e2e/`             | Playwright tests: build the app, start a daemon, open Chromium           |

Rules (lint checks the first four, see [lint/README.md](../../lint/README.md)):

- File and folder names are kebab-case: `sidebar-project-list.tsx`.
- A feature never imports another feature. `app/` puts features together.
- Shared code (`components/`, `lib/`, `assets/`) never imports a feature or `app/`.
- An import is `./x`, `../x` inside the same folder or feature, or `@/...` (the `src` folder).
- No barrel `index.ts` files: import the file itself.
- A component does not call `createSignal` or reach the daemon itself. It uses a named function
  that owns the signal and says what it holds, such as `createConnectionStore` (in `stores/`) or
  `createProjectList` (in `api/`). The daemon client comes from `useDaemonClient()`.
- A page's data is a `DaemonQuestion` in `api/`, read with `createAnswerOnScreen` and asked early in
  `app/preloads.ts`. What the user changes goes through `useDaemonClientForChanges()`, which forgets the
  answers from before the change. See [Preload and kept answers](../../docs/gui.md#preload-and-kept-answers).

## Design system

`src/ui/` holds the parts that every screen uses. Each part takes its behavior (keyboard, focus,
ARIA) from UI SDK and its looks from `cva` variants. See them all with
`bun run --cwd apps/gui gallery`.

| The user needs to                    | Part                                                           |
| ------------------------------------ | -------------------------------------------------------------- |
| Run an action, or go to a page       | `Button`, `IconButton`, `ButtonLink`                           |
| Read a list, one row each            | `ListRow`; a link with `href`                                  |
| Act on one row of a list             | `ActionsMenu` in the `actions` of the `ListRow`                |
| Open a page from one of a few rows   | `LinkStack` with `LinkStackRow`                                |
| Read a list of thousands of rows     | `VirtualRows` around the `ListRow`s, and a search              |
| Read a long log                      | `LineList`                                                     |
| Open or choose a row of a list       | `RowButton`                                                    |
| Write one line                       | `Input` in a `Field` with `FieldLabel` and `FieldError`        |
| Search a list                        | `Input` with `variant="search"`                                |
| Write a message                      | `Composer`                                                     |
| Answer briefly inside a list         | `ShortReply`                                                   |
| Pick one of a few                    | `RadioGroup` (`RadioOption`, `RadioSwatch`, `RadioTile`)       |
| Pick one of two or three, in a row   | `SegmentedControl`                                             |
| Pick one from a long list            | `Select`                                                       |
| Turn a setting on or off             | `Switch`                                                       |
| Take or leave items of a list        | `Checkbox` with a `Label`                                      |
| Set a small number                   | `NumberStepper`                                                |
| Change what a list shows             | `Tabs`                                                         |
| Do one task over the page            | `Dialog`                                                       |
| Fold a group of a list               | `CollapsibleGroup`                                             |
| See items in columns, side by side   | `Board` with `BoardColumn` and `BoardCard`                     |
| Fold a part of a detail panel        | `CollapsibleCard`                                              |
| See a status or a problem            | `StatusPill`, `StatusDot`, `AlertText`                         |
| Know that work runs, and how far     | `Spinner`, `ProgressBar`, `StepCount`                          |
| See how much of a limit is left      | `LimitBar`                                                     |
| Know that someone writes a message   | `WritingDots`, after the text that says who writes             |
| Know that content is late, or absent | `WaitingForContent`, `EmptyState`                              |
| See color beside a page              | `ColorGlow`                                                    |
| See what belongs together, and act   | `GuideCard` with `GuideCardFocus`                              |
| Copy a command for a terminal        | `CommandText`                                                  |
| See the few numbers of a page        | `Stats` with `Stat`                                            |
| See an amount change over time       | `StackedBarChart` with a `ChartLegend`                         |
| Compare amounts of named things      | `RankedBars`                                                   |
| Hear of news from another page       | `NoticeRegion` with a `createNoticeQueue`                      |
| Know where they are                  | `PageTop` (beside the sidebar), `PageHeader`, `SectionHeading` |
| Read a secondary explanation         | `InfoTip`                                                      |
| See what a number is made of         | `DetailsTip`                                                   |

Rules (lint checks the first three):

- A screen has no native `<button>`, `<input>`, `<select>`, `<textarea>` or `<dialog>`.
- Only `ui/` imports `@ui-sdk/*` and `class-variance-authority`. A screen uses a part from `@/ui/`.
- `ui/` knows nothing about Agent OS: no domain types, no daemon, no feature.
- A new look is a new variant in the part, not classes from the caller. A `class` prop is only for the
  place of the part in the layout.
- Work that the daemon answers shows no pending look at first: it most often ends in a few
  milliseconds. `Button` takes `busy` for that, and other parts use `createDelayedPendingLook`
  (`ui/spin-delay.ts`, after 300 ms, then at least 400 ms). A setting shows the value the user chose
  while it is saved.
- Before you make a part, look for it in UI SDK (`node_modules/@ui-sdk/solid/docs/README.md`).
- A new part or variant goes on the gallery page, and its behavior in
  `e2e/design-system-gallery.test.ts`.

Color and empty space (Shubhajit, 2026-12-26):

- A page without the sidebar uses `PageBesideColorPanel` (`components/`): an indigo glow with one short message on
  the left, the page on the right. Each screen, and each state of Setup, has its own
  message: a fact that helps there and that the page does not say. No slogan, no quote.
- A list with nothing in it uses `EmptyState`: plain, no border and no color behind it, in the middle of the page, with a small drawing made for its message
  (`components/empty-state-drawings.tsx`): thin gray lines, and orange for one thing only.
- Connect, Restarting and Stopped show the robot of the logo in a scene made for that page
  (`components/robot-pictures.tsx`). The page is then one gray card with
  everything centered in it, and no logo.
- What belongs together sits in a `GuideCard` (light gray); what the user does now is white (`GuideCardFocus`).
- A guide with steps is one `GuideCard` with the count at its top. Each step that needs the user or
  runs now is a white card on it; the others are one quiet line.
- No color behind content that the user reads or edits, such as lists and forms.

Parts of UI SDK to add next: [gui-design-system.md](../../docs/plans/gui-design-system.md).

## Copy and actions

The owner's rules for every screen (2026-12-26, relaxed the same day). Reviewers check them.

- A page has one main action (one `primary` button). With no project, that action is "Add a
  project" ("Finish setup" while this computer is not ready), and the page shows no other one. The sidebar's "Your projects show here" card uses an `outline`
  button; the sidebar's + shows only when there is a project.
- Delete all text the user can act without. Keep a subheading under a title (`lead`) or a short
  description under a setting, option or step when it adds information the user needs: what a
  setting is for, what a choice means. Settings always say what each setting is for, on the page.
- Only truly secondary explanations go in an `InfoTip`: details most users never need.
- Use words the user knows, with one term for one concept on every surface (a project, a
  repository, the forge). No code names or tech words (daemon, ACP, worktree, npm, SQLite).
- Show each fact once on a page.
- An input has one label and no sublabel, except to show an error. What a setting is for goes in
  its row's description, not under the input.
- Plain, literal copy. No slogans, no cute headings, no "X, not Y".
- A button names the exact action ("Create the folder", "Install adapter", not "Submit" or "OK").
- No eyebrow labels, no numbers with a zero in front ("01"), no ALL CAPS.
- Never join words with a separator (`a · b`, `a | b`, `a / b`). Put each fact in its own element
  and let the layout space them.

## Motion

The rules come from Emil Kowalski's
[find-animation-opportunities and review-animations](https://github.com/emilkowalski/skills). A
screen moves only to answer a press, to show where something came from, or to soften a sudden change.

| What moves                      | How                                                     | Where                    |
| ------------------------------- | ------------------------------------------------------- | ------------------------ |
| A pressed button                | Scale to 0.97 in 160 ms                                 | `press-feedback`         |
| A select list, a menu, a tip    | Fade and grow from its control in 150 ms, out in 100 ms | `popup-motion`           |
| A dialog and its backdrop       | Fade and grow in 250 ms, out in 150 ms                  | `ui/dialog.tsx`          |
| A folding group                 | Height and fade in 200 ms, out in 150 ms                | `ui/collapsible-group`   |
| A new chat message, a next step | Fade and rise 8 px in 200 ms                            | `arrival-motion`         |
| A notice                        | Fades and rises 8 px in 200 ms, fades out               | `arrival-motion`         |
| A finished setup step           | The check fades and grows in 250 ms                     | `setup-step`             |
| Work that runs                  | A spinner turns; a progress bar grows in 300 ms         | `Spinner`, `ProgressBar` |
| The agent writes a reply        | Three dots jump one after the other, 1.05 s a round     | `WritingDots`            |
| Agent OS restarts               | A ring turns around the robot                           | `RobotWakingUpPicture`   |
| The next page                   | The page area fades in 150 ms, not between project tabs | `fade-between-pages`     |

- No motion for what the user does all day: tabs, list rows, keyboard moves. No motion for data that
  the user reads: the task graph, the live log.
- A page change is the exception (Shubhajit, 2026-12-26), but not between the tabs of one project, which
  have their data before the press (Shubhajit, 2026-12-28). The page fades
  to the next one at once and does not wait for its data. Late content stays empty, with a thin line at the
  top of the window after 1 s (`WaitingForContent`).
- `arrival-motion` is only for content that comes while the user looks, not for a page that loads.
  The open setup step is the exception: it also comes in when Setup loads.
- Under 300 ms, `ease-out` (our curve in `app.css`), and only `opacity`, `scale` and `translate`. The
  measured height of a folding group is the exception.
- CSS transitions, not keyframes, so that a second press turns the motion around. `late-line` and
  the `WritingDots` are the exceptions: `app.css` says why.
- Pure CSS, no motion library and no script (a page change needs a few lines of script, because the
  router does not start view transitions): `@starting-style` for content that comes in, and UI SDK's
  `data-starting-style` and `data-ending-style` for its parts. UI SDK keeps a closing part in the page
  until its transition ends, in every browser. The CSS that does the same alone (`overlay`,
  `interpolate-size`) works only in Chromium (checked 2026-12-26).
- With reduced motion, things still fade, but do not move or grow (`motion-safe:`).
- The requirement panel closes at once: its address goes back to Home.

## Styles

Tailwind classes in the components. `styles/app.css` keeps Tailwind's spacing, sizes and grid, and
adds only our fonts (Geist, Geist Mono), our colors (`brand`, `line`, `running`, `chart-*`, `project-*`), and
removes the font weights above 600, so `font-bold` and heavier do not exist.

## Docs for agents

Solid 2, `@ui-sdk/solid` and Tailwind 4 are newer than most training data. Read the skills in
[.agents/skills](../../.agents/skills) (`solid-2.0`, `solid-2.0-cheatsheet`, `ui-sdk`) before
you write a component. The design rules are in
[docs/plans/local-gui.md](../../docs/plans/local-gui.md).
