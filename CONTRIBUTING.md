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
| `gui`      | `apps/gui`            |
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

## Review and merge

One Claude opens the PR, and another one reviews it in the owner's place. The owner is asked only for
very major decisions. A PR under 100 changed lines that touches no risky file needs no reviewer
(`review/chooseReview.ts`). Other PRs get one complete review, then a small review of the fixes.

- [ship-pull-request](.agents/skills/ship-pull-request/SKILL.md): the author's steps.
- [pull-request-reviewer](.agents/agents/pull-request-reviewer.md): what the reviewer looks for, what
  stops a PR, and when to ask the owner.
- [pull-request-second-reviewer](.agents/agents/pull-request-second-reviewer.md): checks only the
  fixes.
- `bun run choose-review <n>`: no reviewer, Sonnet or Opus, from the changed files.
- `bun run merge-accepted-pull-request <n>`: merges the PR if the review accepts it (or it needs no
  review), its latest commit passed `bun run ci` here, the branch has all of `main`, no comment is
  open, and the title is right. The rules are in `review/findReasonsNotToMerge.ts`.

## Releases

To publish the CLI, open the Actions tab on GitHub, choose `release`, then "Run workflow" on
`main` with a version such as `0.1.0`. It makes the tag `v0.1.0` and the release with the binaries
and `install.sh`. Nothing releases on its own.

## Where code goes

Code is grouped by feature. See [docs/folder-layout.md](docs/folder-layout.md): one folder per
feature, interfaces at its root, live Layers in `live/`, tests next to the code. Lint checks the
rules.

## The GUI (`apps/gui`)

Shubhajit set these rules for the GUI only; the rest of the repo keeps its own names and layout.
Details and the folder table: [apps/gui/README.md](apps/gui/README.md).

- Feature folders as in bulletproof-react: `app/`, `features/<feature>/` (`api/`, `components/`,
  `stores/`), and shared `components/`, `lib/`, `assets/`. A feature never imports another
  feature; shared code never imports a feature or `app/`. Imports from outside the folder use
  `@/` (the `src` folder). Lint checks all three.
- File and folder names are kebab-case (Biome checks file names, a test checks folder names).
- Signals live in named functions that say what they hold (`createConnectionStore`,
  `createProjectList`); components do not handle raw signals or call the daemon themselves.
- Buttons, tabs, inputs, dialogs and other basic parts come from the design system in `@/ui/`. Only
  `ui/` uses UI SDK and `cva`, and `ui/` knows nothing about Agent OS. Lint checks both.
- Styles are Tailwind classes. The theme keeps Tailwind's spacing and grid; it adds our fonts and
  colors, and has no font weight above 600.

## Keep the handbook up to date

[docs/handbook.md](docs/handbook.md) tells the flow of Agent OS in plain words, from the user's view.
A PR that changes a flow must update the handbook in the same PR. A flow change is a new or changed
command, RPC, step, status, change name, rule that a user sees, or the name of a service or state
that the handbook names. Also update the KB page of the feature ([docs/README.md](docs/README.md)).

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

### How to test a name

- **Domain words, not code words.** Use words that a user of Agent OS knows. Good:
  `StartingReadyTasks`, `claimAndStartReadyTasks`. Bad: `Passing`, `runPass`, `turn`.
- **Say the result.** A function name tells what it gives or what it does. Good:
  `determineBaseCommitAndBaseBranch`. Bad: a vague noun such as `startPoint` or `resumeOrFresh`.
- **One job for each name.** If you need "or" or "and then" to describe a function, split it.
- **State names.** A state name tells what the system does or waits for now. Good:
  `WaitingForWork`, `StartingReadyTasks`. Use a state, not a boolean flag that changes what a
  state means. Bad: `Passing` with a `wokenDuringPass` flag.
- **Self-check.** Before you push, read only the names in the changed code. If a reader cannot
  guess what a name does without its body, rename it.
