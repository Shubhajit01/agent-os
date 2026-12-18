import { Schema } from "effect"

/**
 * The kinds of contract a task can provide, need, use or alter (docs/task-graph.md). A closed
 * list: a new kind is a code change.
 */
export const CONTRACT_KINDS = [
  "service",
  "layer",
  "rpc",
  "schema",
  "table",
  "client",
  "command",
  "config",
  "step",
] as const

/**
 * A named interface between tasks, `kind:name`, such as `service:RunLog`, `rpc:task.watch` or
 * `step:migration-6`. Normal form: a lower-case kind from `CONTRACT_KINDS`, one `:`, a name.
 */
export const Contract = Schema.String.check(
  Schema.isPattern(new RegExp(`^(${CONTRACT_KINDS.join("|")}):[A-Za-z0-9][A-Za-z0-9._/-]*$`)),
).pipe(Schema.brand("Contract"))
export type Contract = typeof Contract.Type

/**
 * A repository path in one canonical form: relative, no `/` or `./` at the start, no `//`, no
 * `.` or `..` part. A folder ends with `/` and covers every path under it.
 */
export const RepoPath = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isPattern(/^(?!(?:[^/]*\/)*\.{1,2}(?:\/|$))(?:[^/\\\s]+\/)*[^/\\\s]*$/),
).pipe(Schema.brand("RepoPath"))
export type RepoPath = typeof RepoPath.Type

/** The migrations list: tasks only add entries to it. */
export const MIGRATIONS_FILE = "packages/daemon/src/state/live/migrations.ts"

/**
 * Append files: files where tasks only add lines (barrels, the lock file, package manifests,
 * the migrations list). They give no conflict; the runner rebases on `main` and runs the
 * checks again before the PR (6b).
 */
export const isAppendFile = (path: string): boolean => {
  if (path.endsWith("/")) return false
  const name = path.slice(path.lastIndexOf("/") + 1)
  return (
    name === "index.ts" ||
    name === "package.json" ||
    path === "bun.lock" ||
    path === MIGRATIONS_FILE
  )
}

/** Two paths overlap when they are the same, or one is a folder that holds the other. */
export const pathsOverlap = (p: string, q: string): boolean =>
  p === q || (p.endsWith("/") && q.startsWith(p)) || (q.endsWith("/") && p.startsWith(q))
