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

## Local check (optional)

`bun run hooks` sets `core.hooksPath` to `.githooks`. The `commit-msg` hook then runs commitlint
on each commit. No Node needed.

## Where code goes

Code is grouped by feature. See [docs/folder-layout.md](docs/folder-layout.md): one folder per
feature, interfaces at its root, live Layers in `live/`, tests next to the code. Lint checks the
rules.
