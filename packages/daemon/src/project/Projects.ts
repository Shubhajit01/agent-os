import type { ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { GuardError, ProjectLinkTaken } from "../device/index.ts"
import type { ForgeAccessError, ForgeApiError } from "../forge/index.ts"
import type { GitError, PushRejected } from "../git/index.ts"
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
  /** The repo root: the parent of the `.agent-os/` that the link points to. */
  readonly path: string
  readonly forge: ProjectForgeLink | undefined
  /** `missing` when the link is broken: the repo was moved or deleted. */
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
  | ProjectLinkTaken
  | GuardError
  | ProjectStoreError

/**
 * Projects on this device. Journey step 4 (`agent-os init`). Use case over `Git`,
 * `ForgeConnectionStore`, `ForgeApi`, `IdGenerator`, `DeviceGuard` and `ProjectStore`.
 * Flows: docs/daemon-plan.md, "Slice 3 part 1: init a project".
 *
 * Part 2 (signed ledger) adds its steps to `init` where the plan marks the seam: make the
 * keys, write the manifest with `EventStore.init`, `Projector.rebuild`, and push
 * `refs/agent-os/state` with the branch. The interface does not change for that, only the
 * error union grows.
 */
export class Projects extends Context.Service<
  Projects,
  {
    /**
     * Registers the repo as a project and connects it to the forge:
     * Git.repoRoot, ProjectStore.readFromRepo (resume), Git.headCommit, Git.currentBranch,
     * ForgeConnectionStore.get, ForgeApi.getRepo (name taken: `ForgeRepoNameTaken` with a
     * suggested free name, nothing written), IdGenerator.make project,
     * DeviceGuard.linkProject, ProjectStore.save, ForgeApi.createRepo, Git.remoteUrl /
     * addRemote, ForgeApi.gitAuth, Git.push, ProjectStore.save with `pushedAt`.
     *
     * Safe to run again: a finished project is returned as it is; a project that stopped
     * half way (crash, forge down) goes on from the step after the last one saved. It never
     * force-pushes, never changes an existing remote, and never deletes anything.
     */
    readonly init: (input: InitInput) => Effect.Effect<Project, InitError>
    readonly get: (id: ProjectId) => Effect.Effect<Project, ProjectNotFound | ProjectStoreError>
    /** `ProjectStore.list`. A broken link gives status `missing`. */
    readonly list: Effect.Effect<ReadonlyArray<Project>, ProjectStoreError>
    /**
     * Drops a project from this device: `DeviceGuard.unlinkProject` only. The repo, its
     * `.agent-os/` folder, the `agent-os` remote and the forge repo are not touched, so
     * `agent-os init` in the repo gives the same project back.
     */
    readonly forget: (
      id: ProjectId,
    ) => Effect.Effect<void, ProjectNotFound | GuardError | ProjectStoreError>
  }
>()("@agent-os/daemon/project/Projects") {}
