import { type ProjectId, ProjectNotFound, type TaskId } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path } from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { Git, GitError, type GitHttpAuth } from "../../git/index.ts"
import { selfCommand } from "../../lifecycle/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../../project/index.ts"
import { TaskWorktreeFolderError, TaskWorktrees } from "../TaskWorktrees.ts"

/** The folder of the work trees, under the home folder. */
export const WORK_DIR = "work"

/** The branch of a task. All attempts use it. */
export const taskBranch = (task: TaskId) => `agent-os/${task}`

/** One word for `sh`: in single quotes, with each `'` closed, escaped and opened again. */
const shellWord = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/**
 * Git config for the agent process, in the environment (`GIT_CONFIG_COUNT`), scoped to the forge
 * URL: the empty value clears the helpers from the user's config for the forge, then the one
 * helper asks the daemon. No token here: the helper gets it while the claim holds.
 */
export const credentialEnv = (
  forgeUrl: string,
  helper: ReadonlyArray<string>,
): Record<string, string> => {
  const key = `credential.${forgeUrl}.helper`
  return {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: key,
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: key,
    GIT_CONFIG_VALUE_1: `!${helper.map(shellWord).join(" ")}`,
    GIT_TERMINAL_PROMPT: "0",
  }
}

export interface TaskWorktreesOptions {
  /** The helper command for a task. Default: this program, `git-credential --project --task`. */
  readonly credentialHelper?: (project: ProjectId, task: TaskId) => ReadonlyArray<string>
}

/**
 * `TaskWorktrees` with git worktrees of the user's clone (D2): `~/.agent-os/work/<project>/<task>/`.
 * - `prepare`: fetches the base branch from the forge. If the forge has
 *   `agent-os/<task>` (an earlier attempt pushed), the work tree starts from it and `base` is the
 *   merge base; else from the base branch. A work tree or folder left by a crash goes first.
 * - `remove`: removes the work tree and its folder. The branch stays.
 * - `removeLeftoverWorktrees`: the same for each listed task whose folder still exists.
 * - `deleteTaskBranch`: deletes the local branch and the copy of the forge's branch.
 * The user's own work tree, index and `HEAD` are not touched. Folder writes pass
 * `DeviceGuard.allowWrite`; git writes the work tree itself.
 */
export const makeTaskWorktreesLive = (options: TaskWorktreesOptions = {}) =>
  Layer.effect(
    TaskWorktrees,
    Effect.gen(function* () {
      const git = yield* Git
      const forge = yield* ForgeApi
      const registry = yield* ProjectRegistry
      const guard = yield* DeviceGuard
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = path.join((yield* Home).root, WORK_DIR)
      const helper =
        options.credentialHelper ??
        ((project: ProjectId, task: TaskId) =>
          selfCommand(["git-credential", "--project", project, "--task", task]))

      const record = (project: ProjectId) =>
        Effect.flatMap(registry.list, (all) => {
          const found = all.find((p) => p.record.id === project)
          return found === undefined
            ? Effect.fail(new ProjectNotFound({ project }))
            : Effect.succeed(found.record)
        })

      const folder = <A, E extends { readonly message: string }>(
        dir: string,
        effect: Effect.Effect<A, E>,
      ) =>
        Effect.mapError(
          effect,
          (e) => new TaskWorktreeFolderError({ path: dir, reason: e.message }),
        )

      /** The work tree at `dir`, if git knows it, then the folder, if any is left. */
      const clear = (repo: string, dir: string) =>
        Effect.gen(function* () {
          yield* git.removeWorktree(repo, dir)
          if (yield* Effect.orElseSucceed(fs.exists(dir), () => false)) {
            yield* folder(dir, guard.allowWrite(dir))
            // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
            yield* folder(dir, fs.remove(dir, { recursive: true }))
          }
        })

      /** Fetches the forge's base branch (such as `main`) into the repo; gives its tip. */
      const fetchBase = (rec: ProjectRecord, cloneUrl: string, auth: GitHttpAuth) =>
        git.fetch({ repo: rec.repo, url: cloneUrl, branch: rec.forge.branch, auth })

      const cloneUrlOf = ({ forge: { cloneUrl } }: ProjectRecord) =>
        cloneUrl === undefined
          ? Effect.fail(
              new GitError({
                command: "git fetch",
                exitCode: -1,
                stderr: "The project has no repo on the forge yet. Add the project again.",
              }),
            )
          : Effect.succeed(cloneUrl)

      const determineBaseCommitAndBaseBranch = (
        rec: ProjectRecord,
        cloneUrl: string,
        branch: string,
        latestBaseCommit: string,
        auth: GitHttpAuth,
      ) =>
        Effect.gen(function* () {
          const target = { repo: rec.repo, url: cloneUrl, branch, auth }
          if (Option.isNone(yield* git.remoteHead(target)))
            return { from: latestBaseCommit, base: latestBaseCommit }
          const tip = yield* git.fetch(target)
          return { from: tip, base: yield* git.mergeBase(rec.repo, latestBaseCommit, tip) }
        })

      /**
       * An empty place for the work tree at `dir`: what an earlier attempt left (after a crash)
       * goes, and the parent folder is made (after the device guard).
       */
      const freshFolder = (repo: string, dir: string) =>
        Effect.gen(function* () {
          yield* clear(repo, dir)
          yield* folder(dir, guard.allowWrite(dir))
          yield* folder(
            dir,
            // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
            fs.makeDirectory(path.dirname(dir), { recursive: true, mode: 0o700 }),
          )
        })

      return TaskWorktrees.of({
        prepareWorktree: (project, task) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            const branch = taskBranch(task.id)
            const dir = path.join(root, project, task.id)
            const auth = yield* forge.gitAuth
            const cloneUrl = yield* cloneUrlOf(rec)
            const latestBaseCommit = yield* fetchBase(rec, cloneUrl, auth)
            const { from, base } = yield* determineBaseCommitAndBaseBranch(
              rec,
              cloneUrl,
              branch,
              latestBaseCommit,
              auth,
            )
            yield* freshFolder(rec.repo, dir)
            yield* git.addWorktree({ repo: rec.repo, path: dir, branch, from })
            return {
              path: dir,
              branch,
              baseBranch: rec.forge.branch,
              cloneUrl,
              base,
              env: credentialEnv(rec.forge.url, helper(project, task.id)),
            }
          }),

        removeWorktree: (project, workspace) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            yield* clear(rec.repo, workspace.path)
          }),

        removeLeftoverWorktrees: (project, tasks) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            for (const task of tasks) {
              const dir = path.join(root, project, task)
              if (yield* Effect.orElseSucceed(fs.exists(dir), () => false)) {
                yield* clear(rec.repo, dir)
              }
            }
          }),

        deleteTaskBranch: (project, task) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            yield* git.deleteLocalCopiesOfBranch({
              repo: rec.repo,
              branch: taskBranch(task),
            })
          }),
      })
    }),
  )

/** `TaskWorktrees` with the default credential helper (this program). */
export const TaskWorktreesLive = makeTaskWorktreesLive()
