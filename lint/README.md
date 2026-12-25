# Lint rules from slice 1

Biome checks these rules in `bun run check` (CI runs it). `lint/rules.test.ts` tests each rule.
Scope: `packages/*/src` and `apps/*/src`, except where noted. Tests (`*.test.ts`, next to the code) and
`fixtures/` are out of scope for the src rules and may use Node APIs.

| Rule                                                                                                                                           | Where        | Why                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noRestrictedImports`: no `node:*`, `fs`, `path`, `os`, `child_process`, `net`, `bun`                                                          | src          | Use Effect platform services (FileSystem, Path, ChildProcessSpawner, Socket) from `@effect/platform-bun`. They are typed, testable and swappable.                                      |
| `noRestrictedImports`: third-party libs only in `live/`                                                                                        | src          | Libraries (e.g. `ulid`) stay behind our service interface; only live Layers (in a feature's `live/` folder) import them.                                                               |
| `noRestrictedGlobals`: no `Bun`, no `process`                                                                                                  | src          | Same as above. `process.env` goes through `Config`.                                                                                                                                    |
| `plugin/no-real-home`: no `"HOME"`                                                                                                             | src          | Only Home and DeviceGuard read `$HOME`. Other code gets paths from Home, which honours `AGENT_OS_HOME`, so tests never touch the real home.                                            |
| `plugin/fs-write-via-guard`: no FileSystem write calls                                                                                         | src          | Only modules approved to write may do it, and each checks the DeviceGuard first.                                                                                                       |
| `plugin/no-effect-run`: no `Effect.run*`                                                                                                       | packages src | Library code returns Effects; only entry points and tests run them.                                                                                                                    |
| `plugin/transport-layer-name`: no `*ClientLive` / `*ServerLive` export                                                                         | src          | A client or server Layer names its transport (`DaemonClientUnixSocket`, later `...WebSocket`, `...WebRtc`).                                                                            |
| `plugin/feature-boundary`: other features only through `index.ts`                                                                              | packages src | Each feature folder keeps one public API ([docs/folder-layout.md](../docs/folder-layout.md)).                                                                                          |
| `plugin/forget-via-project-registry`: no `deleteProjectState`                                                                                  | src, tests   | Only `ProjectRegistry.forget` deletes a project's Core state, with its record, in one transaction. Allowed only in `ProjectStateStoreSqlite` (definition) and `ProjectRegistrySqlite`. |
| `plugin/no-live-in-interface`: feature root files never import `./live/`                                                                       | packages src | Interfaces stay free of live code. Only `live/`, `index.ts`, `main/` and tests wire Layers.                                                                                            |
| Approved list in `rules.test.ts` (`APPROVED`)                                                                                                  | src          | Only listed modules (all in `live/`) may suppress `fs-write-via-guard` or `no-real-home`. A new one needs a change to the list.                                                        |
| `plugin/gui-import-direction`: shared -> features -> `app/`                                                                                    | GUI src      | A GUI feature never imports another feature or `app/`; `components/`, `lib/`, `assets/` never import a feature or `app/` ([apps/gui/README.md](../apps/gui/README.md)).                |
| `plugin/gui-relative-imports`: `./x` or `../x`, else `@/`                                                                                      | GUI src      | Farther imports use `@/` (the src folder), so `gui-import-direction` sees where they go. A file at the top of a folder or feature uses `@/` for anything outside it.                   |
| `noRestrictedImports`: `@ui-sdk/*` and `class-variance-authority` only in `ui/`; `ui/` imports only them, Solid, `@/assets/` and its own files | GUI src      | One design system: screens use its parts, and it knows nothing about Agent OS ([apps/gui/README.md](../apps/gui/README.md)).                                                           |
| `noRestrictedElements`: no `<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`                                                         | GUI src      | A screen uses the part from `ui/`, so each control has one look and the full keyboard and screen reader support.                                                                       |
| `useFilenamingConvention`: kebab-case, and `gui-folder-names.test.ts`                                                                          | GUI          | Shubhajit's rule for the GUI only: file and folder names in kebab-case. Biome checks file names; the test checks folder names.                                                         |
| `plugin/no-runsync-with-testclock`                                                                                                             | tests        | `TestClock.adjust` and `setTime` are async; `Effect.runSync` fails. Use `Effect.runPromise`.                                                                                           |
| `plugin/no-expect-rejects-or-resolves`: no `expect(promise).rejects` or `.resolves`                                                            | tests        | In Bun 1.4.5 they can lose the output or exit of a running child process, so the test hangs. Await the promise first. Remove this rule when all machines have Bun 1.5.0.               |

## Exceptions

Where Effect has no equivalent, allow one use with a reason:

```ts
// biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup
Bun.which(name)
```

Biome needs the reason after `:`. `--error-on-warnings` fails CI on a suppression that no longer
suppresses anything, so stale exceptions get removed.
