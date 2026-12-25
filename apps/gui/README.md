# Agent OS GUI

The browser app that the daemon serves on `127.0.0.1` (see [docs/gui.md](../../docs/gui.md)).
Solid 2, `@solidjs/router` 2, `@ui-sdk/solid` (beta, exact pin), Tailwind CSS 4 and Vite.

## Run it

```sh
bun run --cwd apps/gui build                         # makes apps/gui/dist
AGENT_OS_GUI_FILES=$PWD/apps/gui/dist agent-os daemon start
```

Then open the link of `gui.createSignInLink` (`agent-os open` comes in a later PR).

## Folders

Feature folders, as in [bulletproof-react](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md),
adapted to Solid. Code flows one way: shared code, then features, then `app/`.

| Folder                | Holds                                                               |
| --------------------- | ------------------------------------------------------------------- |
| `app/`                | The app: `app.tsx`, `router.tsx`, `layout/` (sidebar), `routes/`    |
| `features/<feature>/` | One feature: `api/`, `components/`, `stores/`, `utils/` when needed |
| `components/`         | Shared components (icons)                                           |
| `lib/`                | Shared code set up for the app (`daemon-client.ts`)                 |
| `assets/`             | Static data (Solar icon drawings)                                   |
| `styles/`             | `app.css`: Tailwind and the theme                                   |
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

## Styles

Tailwind classes in the components. `styles/app.css` keeps Tailwind's spacing, sizes and grid, and
adds only our fonts (Geist, Geist Mono), our colors (`brand`, `line`, `running`, `project-*`), and
removes the font weights above 600, so `font-bold` and heavier do not exist.

## Docs for agents

Solid 2, `@ui-sdk/solid` and Tailwind 4 are newer than most training data. Read the skills in
[.claude/skills](../../.claude/skills) (`solid-2.0`, `solid-2.0-cheatsheet`, `ui-sdk`) before
you write a component. The design rules are in
[docs/plans/local-gui.md](../../docs/plans/local-gui.md).
