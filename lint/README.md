# Lint rules from slice 1

Biome checks these rules in `bun run check` (CI runs it). `lint/rules.test.ts` tests each rule.
Scope: `packages/*/src` and `apps/*/src`, except where noted. Tests may use Node APIs for fixtures.

| Rule                                                                                  | Where        | Why                                                                                                                                               |
| ------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noRestrictedImports`: no `node:*`, `fs`, `path`, `os`, `child_process`, `net`, `bun` | src          | Use Effect platform services (FileSystem, Path, ChildProcessSpawner, Socket) from `@effect/platform-bun`. They are typed, testable and swappable. |
| `noRestrictedImports`: third-party libs only in `*Live.ts`                            | src          | Libraries (e.g. `ulid`) stay behind our service interface; only the live Layer imports them.                                                      |
| `noRestrictedGlobals`: no `Bun`, no `process`                                         | src          | Same as above. `process.env` goes through `Config`.                                                                                               |
| `plugin/no-real-home`: no `"HOME"`                                                    | src          | Only Home and DeviceGuard read `$HOME`. Other code gets paths from Home, which honours `AGENT_OS_HOME`, so tests never touch the real home.       |
| `plugin/fs-write-via-guard`: no FileSystem write calls                                | src          | Only modules approved to write may do it, and each checks the DeviceGuard first.                                                                  |
| `plugin/no-effect-run`: no `Effect.run*`                                              | packages src | Library code returns Effects; only entry points and tests run them.                                                                               |
| `plugin/transport-layer-name`: no `*ClientLive` / `*ServerLive` export                | src          | A client or server Layer names its transport (`DaemonClientUnixSocket`, later `...WebSocket`, `...WebRtc`).                                       |
| `plugin/no-runsync-with-testclock`                                                    | tests        | `TestClock.adjust` and `setTime` are async; `Effect.runSync` fails. Use `Effect.runPromise`.                                                      |

## Exceptions

Where Effect has no equivalent, allow one use with a reason:

```ts
// biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup
Bun.which(name)
```

Biome needs the reason after `:`. `--error-on-warnings` fails CI on a suppression that no longer
suppresses anything, so stale exceptions get removed.
