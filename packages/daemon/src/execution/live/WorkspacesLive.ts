import { type ProjectId, ProjectNotFound, type TaskId } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path } from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { Git } from "../../git/index.ts"
import { selfCommand } from "../../lifecycle/index.ts"
import { FORGE_REMOTE, ProjectRegistry } from "../../project/index.ts"
import { WorkspaceFolderError, Workspaces } from "../Workspaces.ts"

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

export interface WorkspacesOptions {
  /** The helper command for a task. Default: this program, `git-credential --project --task`. */
  readonly credentialHelper?: (project: ProjectId, task: TaskId) => ReadonlyArray<string>
}

/**
 * `Workspaces` with git worktrees of the user's clone (D2): `~/.agent-os/work/<project>/<task>/`.
 * - `prepare`: fetches the base branch from the `agent-os` remote. If the forge has
 *   `agent-os/<task>` (an earlier attempt pushed), the work tree starts from it and `base` is the
 *   merge base; else from the base branch. A work tree or folder left by a crash goes first.
 * - `remove`: removes the work tree and its folder. The branch stays.
 * The user's own work tree, index and `HEAD` are not touched. Folder writes pass
 * `DeviceGuard.allowWrite`; git writes the work tree itself.
 */
export const makeWorkspacesLive = (options: WorkspacesOptions = {}) =>
  Layer.effect(
    Workspaces,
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
        Effect.mapError(effect, (e) => new WorkspaceFolderError({ path: dir, reason: e.message }))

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

      return Workspaces.of({
        prepare: (project, task) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            const repo = rec.repo
            const branch = taskBranch(task.id)
            const auth = yield* forge.gitAuth
            const fetch = (b: string) => git.fetch({ repo, remote: FORGE_REMOTE, branch: b, auth })

            // Fetch the forge's base branch: a new task starts from its tip.
            const main = yield* fetch(rec.forge.branch)

            // Resume: a branch that an earlier attempt pushed is the start, and its base is
            // where it left main (merge-base). Else start and base are the tip of main.
            const pushed = yield* git.remoteHead({ repo, remote: FORGE_REMOTE, branch, auth })
            const [from, base] = Option.isSome(pushed)
              ? yield* Effect.flatMap(fetch(branch), (tip) =>
                  Effect.map(git.mergeBase(repo, main, tip), (b) => [tip, b] as const),
                )
              : ([main, main] as const)

            // Crash cleanup: remove a work tree that an earlier attempt left, then make the
            // parent folder (after the device guard).
            const dir = path.join(root, project, task.id)
            yield* clear(repo, dir)
            yield* folder(dir, guard.allowWrite(dir))
            yield* folder(
              dir,
              // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
              fs.makeDirectory(path.dirname(dir), { recursive: true, mode: 0o700 }),
            )

            // The work tree, on the task branch.
            yield* git.addWorktree({ repo, path: dir, branch, from })

            // The agent's git gets a credential helper scoped to the forge URL, never a token.
            return {
              path: dir,
              branch,
              base,
              env: credentialEnv(rec.forge.url, helper(project, task.id)),
            }
          }),

        remove: (project, workspace) =>
          Effect.gen(function* () {
            const rec = yield* record(project)
            yield* clear(rec.repo, workspace.path)
          }),
      })
    }),
  )

/** `Workspaces` with the default credential helper (this program). */
export const WorkspacesLive = makeWorkspacesLive()
