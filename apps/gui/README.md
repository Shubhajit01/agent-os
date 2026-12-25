# Agent OS GUI

The browser app that the daemon serves on `127.0.0.1` (see [docs/gui.md](../../docs/gui.md)).
Solid 2, `@solidjs/router` 2, `@ui-sdk/solid` (beta, exact pin) and Vite.

## Run it

```sh
bun run --cwd apps/gui build                         # makes apps/gui/dist
AGENT_OS_GUI_FILES=$PWD/apps/gui/dist agent-os daemon start
```

Then open the link of `gui.createSignInLink` (`agent-os open` comes in a later PR).

## Folders

| Folder        | Holds                                                          |
| ------------- | -------------------------------------------------------------- |
| `connection/` | Sign-in and the RPC client over the WebSocket                  |
| `shell/`      | The sidebar and the pages around every screen                  |
| `pages/`      | One file for each screen                                       |
| `icons/`      | Solar icons (CC BY 4.0) as SVG bodies                          |
| `e2e/`        | Playwright tests: build the app, start a daemon, open Chromium |

## UI SDK

`@ui-sdk/solid` is newer than most training data. Read the skill in
[.claude/skills/ui-sdk](../../.claude/skills/ui-sdk/SKILL.md) and the docs in
`node_modules/@ui-sdk/solid/docs/llms.txt` before you add a component. The design rules (Geist,
4/8 pt grid, weight 600 at most, Solar duotone icons) are in
[docs/plans/local-gui.md](../../docs/plans/local-gui.md).
