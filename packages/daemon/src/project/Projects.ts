import type {
  FolderUse,
  MergedCodeStatus,
  ProjectAppearance,
  ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ForgeAccessError, ForgeApiError } from "../forge/index.ts"
import type {
  FilesInTheWay,
  FolderHoldsRepositories,
  FolderTooBigForFirstCommit,
  GitError,
  PushRejected,
} from "../git/index.ts"
import type { StateError } from "../state/index.ts"
import type {
  DetachedHead,
  FolderInsideRepository,
  ForgeRepoNameTaken,
  GitRemoteTaken,
  NoCommits,
  NotAGitRepo,
  ProjectAlreadyInitialized,
} from "./Errors.ts"
import type { ProjectForgeLink } from "./ProjectRegistry.ts"

export interface Project {
  readonly id: ProjectId
  readonly name: string
  /** The repo root, as saved in the project record. */
  readonly path: string
  readonly forge: ProjectForgeLink | undefined
  /** `missing` when the repo folder is gone: moved or deleted. */
  readonly status: "ok" | "missing"
  /** The icon and color the GUI shows; not set until the user picks them. */
  readonly appearance?: ProjectAppearance
}

export interface InitInput {
  /** Any folder in the repo. The CLI sends its working folder. */
  readonly path: string
  /**
   * The GUI's "Add a project": a folder in no git repo becomes one, and a repo with no commit gets
   * its first commit (`Git.makeRepositoryWithFirstCommit`), so a stop between the two goes on. A
   * folder inside another repo gives `FolderInsideRepository`. Without it, a folder in no repo
   * gives `NotAGitRepo`, and a repo with no commit `NoCommits`.
   */
  readonly makeRepositoryAndFirstCommitIfMissing?: boolean | undefined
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
  /**
   * The GUI's icon and color, saved with the first record, so a new project never exists without
   * the look the user picked. A project that exists gets it with `setAppearance`.
   */
  readonly appearance: ProjectAppearance | undefined
}

export type InitError =
  | NotAGitRepo
  | FolderInsideRepository
  | FolderHoldsRepositories
  | FolderTooBigForFirstCommit
  | NoCommits
  | DetachedHead
  | ForgeAccessError
  | ForgeApiError
  | ForgeRepoNameTaken
  | GitRemoteTaken
  | ProjectAlreadyInitialized
  | GitError
  | PushRejected
  | StateError

export type MergedCodeError = ProjectNotFound | ForgeAccessError | GitError | StateError

/**
 * Projects on this device. Journey step 4 (`agent-os init`). Use case over `Git`,
 * `ForgeConnectionStore`, `ForgeApi`, `IdGenerator` and `ProjectRegistry`.
 * Flows: docs/projects.md.
 *
 * The Core state (docs/state.md) adds no step to `init`: it is one file in `~/.agent-os/`,
 * made when the daemon starts.
 */
export class Projects extends Context.Service<
  Projects,
  {
    /**
     * Registers the repo as a project and connects it to the forge:
     * Git.repoRoot (with `makeRepositoryAndFirstCommitIfMissing`: Git.makeRepositoryWithFirstCommit
     * for a folder in no repo or a repo with no commit),
     * ProjectRegistry.list (resume: by repo path, or by the `agent-os` remote URL
     * if the clone moved), Git.headCommit, Git.currentBranch,
     * ForgeConnectionStore.get, ForgeApi.getRepo (name taken: `ForgeRepoNameTaken` with a
     * suggested free name, nothing written but the first commit of a plain folder), IdGenerator.make project,
     * ProjectRegistry.save, ForgeApi.createRepo, Git.remoteUrl /
     * addRemote, ForgeApi.gitAuth, Git.push, ProjectRegistry.save with `pushedAt`.
     *
     * Safe to run again: a finished project is returned as it is; a project that stopped
     * half way (crash, forge down) goes on from the step after the last one saved. It never
     * force-pushes, never changes an existing remote, and never deletes anything.
     */
    readonly init: (input: InitInput) => Effect.Effect<Project, InitError>
    /**
     * What `init` with `makeRepositoryAndFirstCommitIfMissing` would do with `folder`, before
     * anything is written: the GUI shows it for the open folder of "Add a project".
     */
    readonly folderUse: (folder: string) => Effect.Effect<FolderUse, GitError | StateError>
    readonly get: (id: ProjectId) => Effect.Effect<Project, ProjectNotFound | StateError>
    /** `ProjectRegistry.list`. A repo folder that is gone gives status `missing`. */
    readonly list: Effect.Effect<ReadonlyArray<Project>, StateError>
    /**
     * Drops a project from this device: `ProjectRegistry.forget`, one transaction for the record
     * and all its Core state. The repo, the `agent-os` remote and the forge repo are not
     * touched. `agent-os init` again makes a new project ID.
     */
    readonly forget: (id: ProjectId) => Effect.Effect<void, ProjectNotFound | StateError>
    /** `ProjectRegistry.setAppearance`: the icon and color in the GUI sidebar. */
    readonly setAppearance: (
      id: ProjectId,
      appearance: ProjectAppearance,
    ) => Effect.Effect<void, ProjectNotFound | StateError>
    /**
     * Compares the user's folder with the base branch on the forge, after a fetch of it into
     * `refs/remotes/agent-os/<branch>`. The user's branches and files are not touched.
     */
    readonly mergedCodeStatus: (id: ProjectId) => Effect.Effect<MergedCodeStatus, MergedCodeError>
    /**
     * Gets the merged code into the user's folder when the status is `ReadyToGet`
     * (`Git.moveOpenBranchForward`); in any other status it changes nothing. Gives the status now.
     */
    readonly getMergedCode: (
      id: ProjectId,
    ) => Effect.Effect<MergedCodeStatus, MergedCodeError | FilesInTheWay>
  }
>()("@agent-os/daemon/project/Projects") {}
