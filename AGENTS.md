# Agent OS: notes for agents

- Stack: Bun (runtime, package manager, workspaces, `bun test`), TypeScript, Effect 4
  (`effect`, `effect/rpc`, `effect/cli`; services are `Context.Service`), fast-check, Biome.
- Effect 4 is newer than most training data. Check `node_modules/effect/dist/*.d.ts` for the API.
  Example: `Schema.TaggedError`, `Schema.Literals([...])`, `Schema.DateTimeUtcFromString`, `Config.String`.
- Workflow: domain first. Write service interfaces, get them accepted in review, then write Layers.
  Do not write live Layers before that. Read docs/overview.md first; plans are in docs/plans.
- Layout: feature folders; interfaces at the feature root, live Layers in `live/`, tests next to
  the code, other features only through `index.ts`. Read docs/folder-layout.md before adding files.
- Handbook: a PR that changes a flow (command, RPC, step, status, change name, or a name the
  handbook uses) must update docs/handbook.md and the feature's KB page in the same PR.
- Checks: `bun run check` and `bun test` must pass.
- Review and merge: every PR goes through the `ship-pull-request` skill. Another Claude reviews it as
  the owner does (small safe PRs need no reviewer); an accepted PR merges with `bun run merge-accepted-pull-request <n>`.
- Lint rules from past lessons: see lint/README.md. Allow an exception only with a `biome-ignore` reason.
- Commits and PR titles: Conventional Commits, `type(scope): subject`. CI checks them.
  Types, scopes and examples: CONTRIBUTING.md (source: commitlint.config.ts).
- Readable code: names say what things are, in easy words (long is fine). No comments that explain
  the code. Comments only as JSDoc or for a decision. Split big `Effect.gen` bodies into named steps.
  Test each name: domain words, not code words (`StartingReadyTasks`, not `Passing`); the name says
  the result (`determineBaseCommitAndBaseBranch`, not `startPoint`); one job for each name (split if
  it needs "or" or "and then"); a state says what the system does or waits for (`WaitingForWork`),
  and a state is better than a boolean flag. Before you push, read only the names: if one does not
  say what it does without its body, rename it. Details: CONTRIBUTING.md.
- GUI (`apps/gui` only): bulletproof-react feature folders, kebab-case file and folder names, signals inside
  named `create...` functions (no raw signals in components), basic parts from `@/ui/`, Tailwind with no weight above 600.
  Read apps/gui/README.md (with its copy rules: one main action per page, no text the user can act without, tooltips for
  secondary text) and the Solid 2 and ui-sdk skills before you change it.
