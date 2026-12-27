import { Effect, FileSystem, Layer, Option, Path } from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { FORGE_DATA_FOLDER, ForgeConnectionStore, LocalForge } from "../../forge/index.ts"
import { Git } from "../../git/index.ts"
import {
  type ProjectRecord,
  ProjectRegistry,
  removeGitRemoteOfOlderAgentOs,
} from "../../project/index.ts"
import { errorText } from "../../state/index.ts"
import { Uninstaller } from "../Uninstaller.ts"

/**
 * `Uninstaller` on the live services. Each step before the home removal is best effort: a failure
 * becomes a line in `problems`, and the next step runs.
 */
export const UninstallerLive = Layer.effect(
  Uninstaller,
  Effect.gen(function* () {
    const registry = yield* ProjectRegistry
    const git = yield* Git
    const forgeConnection = yield* ForgeConnectionStore
    const localForge = yield* LocalForge
    const guard = yield* DeviceGuard
    const home = yield* Home
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const forgeDataFolder = path.join(home.root, FORGE_DATA_FOLDER)

    /** Adds `what` and the error to the problems of this uninstall. */
    type NoteProblem = (what: string) => (error: unknown) => Effect.Effect<void>

    const savedProjects = (noteProblem: NoteProblem) =>
      registry.list.pipe(
        Effect.map((projects) => projects.map(({ record }) => record)),
        Effect.catch((error) => Effect.as(noteProblem("could not read the projects")(error), [])),
      )

    const removeAgentOsFromRepos = (
      noteProblem: NoteProblem,
      projects: ReadonlyArray<ProjectRecord>,
    ) =>
      Effect.gen(function* () {
        const cleanedRepos: Array<string> = []
        for (const project of projects) {
          yield* removeGitRemoteOfOlderAgentOs(git, project).pipe(
            Effect.andThen(git.deleteRefsOfAgentOs(project.repo)),
            Effect.andThen(Effect.sync(() => void cleanedRepos.push(project.repo))),
            Effect.catch(
              noteProblem(
                `${project.repo}: delete the git refs under refs/agent-os/ by hand, and the git remote "agent-os" if an older version added it`,
              ),
            ),
          )
        }
        return cleanedRepos
      })

    /** After the home folder is gone: then git sees that the task work trees are gone too. */
    const forgetRemovedWorktrees = (noteProblem: NoteProblem, repos: ReadonlyArray<string>) =>
      Effect.forEach(
        repos,
        (repo) =>
          git
            .pruneWorktrees(repo)
            .pipe(Effect.catch(noteProblem(`${repo}: run "git worktree prune" by hand`))),
        { discard: true },
      )

    const savedForge = (noteProblem: NoteProblem) =>
      forgeConnection.get.pipe(
        Effect.catch((error) =>
          Effect.as(noteProblem("could not read the forge")(error), Option.none()),
        ),
      )

    const removeForgeTokenAndLocalForge = (noteProblem: NoteProblem) =>
      Effect.gen(function* () {
        const saved = yield* savedForge(noteProblem)
        if (Option.isNone(saved)) return
        const managed = saved.value.connection.mode === "managed"
        yield* forgeConnection.remove.pipe(
          Effect.catch(noteProblem("remove the forge token from the OS keychain by hand")),
        )
        if (managed) {
          yield* localForge.remove.pipe(
            Effect.catch(noteProblem("stop and remove the local Gitea binary by hand")),
          )
        }
      })

    return Uninstaller.of({
      uninstall: ({ removeForgeData }) =>
        Effect.gen(function* () {
          const problems: Array<string> = []
          const noteProblem: NoteProblem = (what) => (error) =>
            Effect.sync(() => void problems.push(`${what}: ${errorText(error)}`))
          const projects = yield* savedProjects(noteProblem)
          const cleanedRepos = yield* removeAgentOsFromRepos(noteProblem, projects)
          yield* removeForgeTokenAndLocalForge(noteProblem)
          yield* guard
            .removeHome(removeForgeData ? [] : [FORGE_DATA_FOLDER])
            .pipe(
              Effect.catchTag(
                "GuardError",
                noteProblem(`delete what is left of ${home.root} by hand`),
              ),
            )
          yield* forgetRemovedWorktrees(
            noteProblem,
            projects.map(({ repo }) => repo),
          )
          const forgeDataKept = yield* Effect.orElseSucceed(fs.exists(forgeDataFolder), () => false)
          return {
            cleanedRepos,
            problems,
            ...(forgeDataKept ? { forgeDataKeptIn: forgeDataFolder } : {}),
          }
        }),
    })
  }),
)
