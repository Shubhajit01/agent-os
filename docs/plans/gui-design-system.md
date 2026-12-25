# More UI SDK parts for the GUI

The design system ([apps/gui/README.md](../../apps/gui/README.md)) uses only a part of UI SDK. Add one of these when its screen is built, in this order:

| Part                                            | Where it helps                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Button that waits (`onClick` returns a promise) | Every save: the button blocks a second press and tells screen readers that it works. The screens keep a `Saving` state by hand today. |
| Toast                                           | "Saved", or "Not saved" with "Try again", wherever the user is on a long page.                                                        |
| Alert Dialog                                    | Forget a project, disconnect the forge: say what is lost. Now a second press on the same button is the check.                         |
| Scroll Area with `stickToEnd`                   | The chat and the live log: follow new text, and stop when the user scrolls up.                                                        |
| Command and Shortcuts                           | Ctrl+K: go to a requirement, a task or a page.                                                                                        |
| Tooltip                                         | Icon buttons. Now they use `title`, which the keyboard does not show.                                                                 |
| Timeline, Stepper                               | Activity and Setup: arrow keys between the entries or steps.                                                                          |
| Trigger Menu                                    | `@file` and `/command` in the message box.                                                                                            |
| Waterfall                                       | How long each task attempt, review and check took.                                                                                    |
| `createAgent` (WebMCP)                          | A coding agent uses the GUI through named tools. Needs a decision on permissions first.                                               |
