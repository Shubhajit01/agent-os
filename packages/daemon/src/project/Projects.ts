import type { ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ForgeAccessError, ForgeApiError } from "../forge/index.ts"
import type { GitError, PushRejected } from "../git/index.ts"
import type { StateError } from "../state/index.ts"
import type {
  DetachedHead,
  ForgeRepoNameTaken,
  GitRemoteTaken,
  NoCommits,
  NotAGitRepo,
  ProjectAlreadyInitialized,
  ProjectStoreError,
} from "./Errors.ts"
import type { ProjectForgeLink } from "./ProjectStore.ts"

export interface Project {
  readonly id: ProjectId
  readonly name: string
  /** The repo root, as saved in the project record. */
  readonly path: string
  readonly forge: ProjectForgeLink | undefined
  /** `missing` when the repo folder is gone: moved or deleted. */
  readonly status: "ok" | "missing"
}

export interface InitInput {
  /** Any folder in the repo. The CLI sends its working folder. */
  readonly path: string
  /**
   * The project name, also the forge repo name. Default: the repo folder name, made safe
   * for a forge repo name. When it is taken, init fails with `ForgeRepoNameTaken` and a
   * suggested free name; the CLI asks the user and calls init again with this field.
   */
  readonly name: string | undefined
  /**
   * Use this existing forge repo (owned by the token user) and do not make a new one.
   * Without it, init makes a new repo and refuses a name that is taken.
   */
  readonly forgeRepo: string | undefined
}

export type InitError =
  | NotAGitRepo
  | NoCommits
  | DetachedHead
  | ForgeAccessError
  | ForgeApiError
  | ForgeRepoNameTaken
  | GitRemoteTaken
  | ProjectAlreadyInitialized
  | GitError
  | PushRejected
  | ProjectStoreError

/**
 * Projects on this device. Journey step 4 (`agent-os init`). Use case over `Git`,
 * `ForgeConnectionStore`, `ForgeApi`, `IdGenerator`, `ProjectStore` and `Store` (forget).
 * Flows: docs/daemon-plan.md, "Slice 3 part 1: init a project".
 *
 * The Core state (docs/core-state.md) adds no step to `init`: it is one file in `~/.agent-os/`,
 * made when the daemon starts.
 */
export class Projects extends Context.Service<
  Projects,
  {
    /**
     * Registers the repo as a project and connects it to the forge:
     * Git.repoRoot, ProjectStore.list (resume: by repo path, or by the `agent-os` remote URL
     * if the clone moved), Git.headCommit, Git.currentBranch,
     * ForgeConnectionStore.get, ForgeApi.getRepo (name taken: `ForgeRepoNameTaken` with a
     * suggested free name, nothing written), IdGenerator.make project,
     * ProjectStore.save, ForgeApi.createRepo, Git.remoteUrl /
     * addRemote, ForgeApi.gitAuth, Git.push, ProjectStore.save with `pushedAt`.
     *
     * Safe to run again: a finished project is returned as it is; a project that stopped
     * half way (crash, forge down) goes on from the step after the last one saved. It never
     * force-pushes, never changes an existing remote, and never deletes anything.
     */
    readonly init: (input: InitInput) => Effect.Effect<Project, InitError>
    readonly get: (id: ProjectId) => Effect.Effect<Project, ProjectNotFound | ProjectStoreError>
    /** `ProjectStore.list`. A repo folder that is gone gives status `missing`. */
    readonly list: Effect.Effect<ReadonlyArray<Project>, ProjectStoreError>
    /**
     * Drops a project from this device, in one transaction (`Store.transaction`):
     * `ProjectStore.delete` (the record; none: `ProjectNotFound`) and `Store.forgetProject`
     * (requirements, tasks, discussions, history). A failure keeps all of it. The repo, the `agent-os`
     * remote and the forge repo are not touched. `agent-os init` again makes a new project ID.
     */
    readonly forget: (
      id: ProjectId,
    ) => Effect.Effect<void, ProjectNotFound | ProjectStoreError | StateError>
  }
>()("@agent-os/daemon/project/Projects") {}
