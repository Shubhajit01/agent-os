# Contributing

## Commit and PR titles

Use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`.
PRs are squash-merged, so the PR title becomes the commit on `main`. CI (`commits` workflow)
checks the PR title and each commit in the PR with `commitlint.config.ts`.

Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.

Scopes (optional; if you write one, use one of these):

| Scope      | Where                 |
| ---------- | --------------------- |
| `domain`   | `packages/domain`     |
| `protocol` | `packages/protocol`   |
| `daemon`   | `packages/daemon`     |
| `cli`      | `apps/cli`            |
| `lint`     | `lint/`, `biome.json` |
| `deps`     | dependency updates    |
| `repo`     | root config, tooling  |

Examples:

```
feat(daemon): add DaemonServerUnixSocket
fix(cli): show doctor output when the daemon is down
ci: check PR titles with commitlint
feat(protocol)!: rename status RPC
```

Add `!` after the type or scope for a breaking change.

## Local checks (optional)

`bun run hooks` sets `core.hooksPath` to `.githooks`. Then:

- `commit-msg` runs commitlint on each commit.
- `pre-push` runs commitlint on the pushed commits, then the CI checks (`bun run ci`: lint, type
  check, Effect diagnostics and the test groups of CI, as parallel jobs, about 10 s). A failed
  job stops the push and shows its output. Skip once: `git push --no-verify`.

No Node needed.

## Where code goes

Code is grouped by feature. See [docs/folder-layout.md](docs/folder-layout.md): one folder per
feature, interfaces at its root, live Layers in `live/`, tests next to the code. Lint checks the
rules.

## Readable code

Code must read on its own. Do not write comments to explain it.

- Every name (function, variable, method, class) says what it is or does, in easy words. A long
  name is fine, but not too long.
- Split a big `Effect.gen` body into small named step functions. The main body then reads as a
  list of steps.
- Write a comment only as JSDoc, or for what the code cannot show, such as a decision or a
  non-obvious reason.

Bad:

```ts
// get the base commit
const c = yield* git.rev(b)
// make a folder for the worktree
const f = yield* fs.mk(p)
```

Good:

```ts
const baseCommit = yield* determineBaseCommit(baseBranch)
const worktreeFolder = yield* createFreshFolder(worktreePath)
```
