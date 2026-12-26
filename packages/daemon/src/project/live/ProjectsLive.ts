import { type FolderUse, type MergedCodeStatus, ProjectId, ProjectNotFound } from "@agent-os/domain"
import { DateTime, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { ForgeApi, ForgeConnectionStore, savedConnection } from "../../forge/index.ts"
import { Git, type GitError } from "../../git/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import type { StateError } from "../../state/index.ts"
import {
  DetachedHead,
  FolderInsideRepository,
  ForgeRepoNameTaken,
  GitRemoteTaken,
  NoCommits,
  NotAGitRepo,
  ProjectAlreadyInitialized,
} from "../Errors.ts"
import {
  FORGE_REMOTE,
  type ListedProject,
  type ProjectForgeLink,
  type ProjectRecord,
  ProjectRegistry,
} from "../ProjectRegistry.ts"
import { type Project, Projects } from "../Projects.ts"

/** How many `<name>-<n>` names init tries before it suggests a name with a random end. */
const MAX_SUGGESTIONS = 50

/**
 * A name the forge accepts for a repo: letters, digits, `-`, `_`, `.`; other characters become
 * `-`; no `-` or `.` at the ends; no `.git` at the end; at most 100 characters.
 * An empty result is `project`.
 */
export const forgeRepoName = (raw: string): string => {
  const name = raw
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/(\.git)+$/i, "")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100)
    .replace(/[-.]+$/g, "")
  return name === "" ? "project" : name
}

const decodeProjectId = Schema.decodeUnknownEffect(ProjectId)

const toProject = (repo: string, record: ProjectRecord): Project => ({
  id: record.id,
  name: record.name,
  path: repo,
  forge: record.forge,
  status: "ok",
  ...(record.appearance === undefined ? {} : { appearance: record.appearance }),
})

const IN_FOLDER: MergedCodeStatus = { _tag: "InFolder" }

/** What "Get merged code" can do for a folder that differs from the forge like this. */
export const mergedCodeStatusOf = (folder: {
  readonly commitsOnlyInFolder: number
  readonly missingCommitCount: number
  readonly openBranch: string | undefined
  readonly baseBranch: string
}): MergedCodeStatus => {
  const { missingCommitCount, openBranch, baseBranch } = folder
  if (missingCommitCount === 0) return IN_FOLDER
  if (openBranch !== baseBranch) {
    return {
      _tag: "AnotherBranchIsOpen",
      missingCommitCount,
      baseBranch,
      ...(openBranch === undefined ? {} : { openBranch }),
    }
  }
  return folder.commitsOnlyInFolder > 0
    ? {
        _tag: "FolderHasItsOwnCommits",
        missingCommitCount,
        mergedCodeBranch: `${FORGE_REMOTE}/${baseBranch}`,
      }
    : { _tag: "ReadyToGet", missingCommitCount }
}

/**
 * `Projects`: `agent-os init`, the list, forget, and the icon and color in the GUI. Flows in docs/projects.md.
 *
 * `init` saves its progress in the `projects` table after each step that changes
 * something (record, forge repo, push), and each step is safe to do twice. So a crash, or a forge that is down,
 * stops init in a state that `init` again finishes. Nothing is written before the name is free.
 * It never force-pushes, never changes an existing remote, and never deletes anything.
 */
export const ProjectsLive = Layer.effect(
  Projects,
  Effect.gen(function* () {
    const git = yield* Git
    const registry = yield* ProjectRegistry
    const forge = yield* ForgeApi
    const connections = yield* ForgeConnectionStore
    const ids = yield* IdGenerator
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem

    const connection = Effect.map(savedConnection(connections), (s) => s.connection)

    /** The first free `<name>-2`, `<name>-3`, ... on the forge. */
    const suggest = (owner: string, name: string) =>
      Effect.gen(function* () {
        for (let n = 2; n <= MAX_SUGGESTIONS + 1; n++) {
          const candidate = forgeRepoName(`${name}-${n}`)
          if (Option.isNone(yield* forge.getRepo({ owner, name: candidate }))) return candidate
        }
        return forgeRepoName(`${name}-${(yield* ids.make("project")).slice(-6).toLowerCase()}`)
      })

    /** Forge repo, remote, push: the steps after the record exists. Each one resumes. */
    const finish = (repo: string, start: ProjectRecord) =>
      Effect.gen(function* () {
        let record = start
        const ref = { owner: record.forge.owner, name: record.forge.name }
        yield* connection
        const found = yield* forge.getRepo(ref)
        const forgeRepo = Option.isSome(found)
          ? found.value
          : yield* forge.createRepo({
              name: ref.name,
              description: `Agent OS project ${record.id}`,
              private: true,
              defaultBranch: record.forge.branch,
            })
        if (
          record.forge.webUrl !== forgeRepo.webUrl ||
          record.forge.cloneUrl !== forgeRepo.cloneUrl
        ) {
          record = {
            ...record,
            forge: { ...record.forge, webUrl: forgeRepo.webUrl, cloneUrl: forgeRepo.cloneUrl },
          }
          yield* registry.save(record)
        }

        const remote = yield* git.remoteUrl(repo, FORGE_REMOTE)
        if (Option.isNone(remote)) {
          yield* git.addRemote(repo, FORGE_REMOTE, forgeRepo.cloneUrl)
        } else if (remote.value !== forgeRepo.cloneUrl) {
          return yield* new GitRemoteTaken({ remote: FORGE_REMOTE, url: remote.value })
        }

        const branch = record.forge.branch
        yield* git.push({
          repo,
          remote: FORGE_REMOTE,
          refspecs: [`refs/heads/${branch}:refs/heads/${branch}`],
          auth: yield* forge.gitAuth,
        })
        record = { ...record, forge: { ...record.forge, pushedAt: yield* DateTime.now } }
        yield* registry.save(record)
        return toProject(repo, record)
      })

    const listed = (l: ListedProject): Project => ({
      ...toProject(l.record.repo, l.record),
      status: l._tag === "Ok" ? "ok" : "missing",
    })

    /**
     * The record of this repo: by path, or else by the URL of its `agent-os` remote when the
     * record's own folder is gone (the clone moved). A moved record is saved with the new path.
     */
    const recordOf = (repo: string) =>
      Effect.gen(function* () {
        const all = yield* registry.list
        const byPath = all.find((l) => l.record.repo === repo)
        if (byPath !== undefined) return Option.some(byPath.record)
        const remote = yield* git.remoteUrl(repo, FORGE_REMOTE)
        if (Option.isNone(remote)) return Option.none<ProjectRecord>()
        const moved = all.find(
          (l) => l._tag === "Missing" && l.record.forge.cloneUrl === remote.value,
        )
        if (moved === undefined) return Option.none<ProjectRecord>()
        const record: ProjectRecord = { ...moved.record, repo }
        yield* registry.save(record)
        return Option.some(record)
      })

    const find = (id: ProjectId) =>
      Effect.flatMap(registry.list, (all) => {
        const hit = all.find((l) => l.record.id === id)
        return hit === undefined
          ? Effect.fail(new ProjectNotFound({ project: id }))
          : Effect.succeed(listed(hit))
      })

    /** Git gives real paths, and a picked folder can be reached through a symbolic link. */
    const isTheSameFolder = (repoRoot: string, folder: string) =>
      Effect.map(
        Effect.forEach([repoRoot, folder], (each) =>
          fs.realPath(each).pipe(Effect.orElseSucceed(() => each)),
        ),
        ([realRoot, realFolder]) => realRoot === realFolder,
      )

    /**
     * The repo that holds `folder`. With `makeRepository`, `folder` itself becomes a repo with a
     * first commit when it is in none or has no commit yet, and a folder inside another repo is
     * refused.
     */
    const findOrMakeRepository = (folder: string, makeRepository: boolean) =>
      Effect.gen(function* () {
        const root = yield* git.repoRoot(folder)
        if (Option.isNone(root)) {
          if (!makeRepository) return yield* new NotAGitRepo({ path: folder })
          yield* git.makeRepositoryWithFirstCommit(folder)
          return Option.getOrElse(yield* git.repoRoot(folder), () => folder)
        }
        if (!makeRepository) return root.value
        if (!(yield* isTheSameFolder(root.value, folder))) {
          return yield* new FolderInsideRepository({
            folder,
            repository: root.value,
            reason: `It is inside the repository ${root.value}. Add that repository, or choose a folder outside it.`,
          })
        }
        if (Option.isNone(yield* git.headCommit(root.value))) {
          yield* git.makeRepositoryWithFirstCommit(root.value)
        }
        return root.value
      })

    const useOfRepository = (
      folder: string,
      repository: string,
    ): Effect.Effect<FolderUse, GitError | StateError> =>
      Effect.gen(function* () {
        if (!(yield* isTheSameFolder(repository, folder))) {
          return { _tag: "InsideRepository", repository } satisfies FolderUse
        }
        const record = yield* recordOf(repository)
        if (Option.isSome(record)) {
          return { _tag: "AlreadyAProject", projectName: record.value.name } satisfies FolderUse
        }
        return { _tag: "UsingTheRepository", repository } satisfies FolderUse
      })

    const useOfPlainFolder = (folder: string): Effect.Effect<FolderUse, GitError> =>
      git.checkFolderCanBecomeRepository(folder).pipe(
        Effect.as({ _tag: "MakingItARepository" } satisfies FolderUse),
        Effect.catchTags({
          FolderHoldsRepositories: ({ repositories }) =>
            Effect.succeed({ _tag: "HoldsRepositories", repositories } satisfies FolderUse),
          FolderTooBigForFirstCommit: ({ fileLimit }) =>
            Effect.succeed({ _tag: "TooManyFiles", fileLimit } satisfies FolderUse),
        }),
      )

    /** The commit of the base branch on the forge now, and how the user's folder differs from it. */
    const compareFolderWithForge = (project: Project, projectForge: ProjectForgeLink) =>
      Effect.gen(function* () {
        const mergedCommit = yield* git.fetch({
          repo: project.path,
          remote: FORGE_REMOTE,
          branch: projectForge.branch,
          auth: yield* forge.gitAuth,
        })
        const { onlyInHead, onlyInCommit } = yield* git.countCommitsApart(
          project.path,
          mergedCommit,
        )
        const openBranch = yield* git.currentBranch(project.path)
        return {
          folder: project.path,
          mergedCommit,
          status: mergedCodeStatusOf({
            commitsOnlyInFolder: onlyInHead,
            missingCommitCount: onlyInCommit,
            openBranch: Option.getOrUndefined(openBranch),
            baseBranch: projectForge.branch,
          }),
        }
      })

    /** `undefined` for a project with no code on the forge yet, or whose folder is gone. */
    const compareProjectWithForge = (id: ProjectId) =>
      Effect.gen(function* () {
        const project = yield* find(id)
        if (project.status === "missing" || project.forge?.pushedAt === undefined) return undefined
        return yield* compareFolderWithForge(project, project.forge)
      })

    return Projects.of({
      mergedCodeStatus: (id) =>
        Effect.map(compareProjectWithForge(id), (comparison) => comparison?.status ?? IN_FOLDER),

      getMergedCode: (id) =>
        Effect.gen(function* () {
          const comparison = yield* compareProjectWithForge(id)
          if (comparison === undefined) return IN_FOLDER
          if (comparison.status._tag !== "ReadyToGet") return comparison.status
          yield* git.moveOpenBranchForward(comparison.folder, comparison.mergedCommit)
          return IN_FOLDER
        }),

      folderUse: (folder) =>
        Effect.flatMap(git.repoRoot(folder), (root) =>
          Option.isSome(root) ? useOfRepository(folder, root.value) : useOfPlainFolder(folder),
        ),
      init: ({ path: from, name, forgeRepo, appearance, makeRepositoryAndFirstCommitIfMissing }) =>
        Effect.gen(function* () {
          const repo = yield* findOrMakeRepository(
            from,
            makeRepositoryAndFirstCommitIfMissing === true,
          )

          const existing = yield* recordOf(repo)
          if (Option.isSome(existing)) {
            const record = existing.value
            const differs =
              (name !== undefined && forgeRepoName(name) !== record.name) ||
              (forgeRepo !== undefined && forgeRepoName(forgeRepo) !== record.forge.name)
            if (differs) {
              return yield* new ProjectAlreadyInitialized({
                project: record.id,
                projectName: record.name,
                forgeRepo: `${record.forge.owner}/${record.forge.name}`,
              })
            }
            if (appearance !== undefined) {
              yield* registry
                .setAppearance(record.id, appearance)
                .pipe(Effect.catchTag("ProjectNotFound", Effect.die))
            }
            const recordWithLook = appearance === undefined ? record : { ...record, appearance }
            if (record.forge.pushedAt !== undefined) return toProject(repo, recordWithLook)
            return yield* finish(repo, recordWithLook)
          }

          if (Option.isNone(yield* git.headCommit(repo))) {
            return yield* new NoCommits({ path: repo })
          }
          const branch = yield* git.currentBranch(repo)
          if (Option.isNone(branch)) return yield* new DetachedHead({ path: repo })
          const conn = yield* connection

          const repoName = forgeRepoName(forgeRepo ?? name ?? path.basename(repo))
          if (forgeRepo === undefined) {
            const taken = yield* forge.getRepo({ owner: conn.user, name: repoName })
            if (Option.isSome(taken)) {
              return yield* new ForgeRepoNameTaken({
                repo: `${conn.user}/${repoName}`,
                webUrl: taken.value.webUrl,
                suggested: yield* suggest(conn.user, repoName),
              })
            }
          }

          const id = yield* decodeProjectId(yield* ids.make("project")).pipe(Effect.orDie)
          const record: ProjectRecord = {
            id,
            repo,
            name: name === undefined ? repoName : forgeRepoName(name),
            createdAt: yield* DateTime.now,
            forge: {
              provider: conn.provider,
              url: conn.url,
              owner: conn.user,
              name: repoName,
              branch: branch.value,
            },
            ...(appearance === undefined ? {} : { appearance }),
          }
          yield* registry.save(record)
          return yield* finish(repo, record)
        }),

      get: find,

      list: Effect.map(registry.list, (all) => all.map(listed)),

      forget: registry.forget,

      setAppearance: registry.setAppearance,
    })
  }),
)
