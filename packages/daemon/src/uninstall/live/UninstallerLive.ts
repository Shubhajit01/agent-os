import { Effect, FileSystem, Layer, Option, Path } from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { CONTAINER_NAME, ForgeConnectionStore, LocalForgeContainer } from "../../forge/index.ts"
import { Git } from "../../git/index.ts"
import { FORGE_REMOTE, ProjectRegistry } from "../../project/index.ts"
import { errorText } from "../../state/index.ts"
import { Uninstaller } from "../Uninstaller.ts"

/** The home folder entry that holds the forge data: `~/.agent-os/forge`. */
export const FORGE_DATA_ENTRY = "forge"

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
    const forgeContainer = yield* LocalForgeContainer
    const guard = yield* DeviceGuard
    const home = yield* Home
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const forgeDataFolder = path.join(home.root, FORGE_DATA_ENTRY)

    /** Adds `what` and the error to the problems of this uninstall. */
    type NoteProblem = (what: string) => (error: unknown) => Effect.Effect<void>

    const removeForgeRemoteOfEachProject = (noteProblem: NoteProblem) =>
      Effect.gen(function* () {
        const projects = yield* registry.list.pipe(
          Effect.catch((error) => Effect.as(noteProblem("could not read the projects")(error), [])),
        )
        const cleanedRepos: Array<string> = []
        for (const { record } of projects) {
          yield* Effect.gen(function* () {
            yield* git.removeRemote(record.repo, FORGE_REMOTE)
            yield* git.pruneWorktrees(record.repo)
            cleanedRepos.push(record.repo)
          }).pipe(
            Effect.catch(
              noteProblem(`${record.repo}: remove the git remote "${FORGE_REMOTE}" by hand`),
            ),
          )
        }
        return cleanedRepos
      })

    const savedForge = (noteProblem: NoteProblem) =>
      forgeConnection.get.pipe(
        Effect.catch((error) =>
          Effect.as(noteProblem("could not read the forge")(error), Option.none()),
        ),
      )

    const removeForgeTokenAndContainer = (noteProblem: NoteProblem) =>
      Effect.gen(function* () {
        const saved = yield* savedForge(noteProblem)
        if (Option.isNone(saved)) return
        const managed = saved.value.connection.mode === "managed"
        yield* forgeConnection.remove.pipe(
          Effect.catch(noteProblem("remove the forge token from the OS keychain by hand")),
        )
        if (managed) {
          yield* forgeContainer.remove.pipe(
            Effect.catch(noteProblem(`remove the Docker container ${CONTAINER_NAME} by hand`)),
          )
        }
      })

    return Uninstaller.of({
      uninstall: ({ removeForgeData }) =>
        Effect.gen(function* () {
          const problems: Array<string> = []
          const noteProblem: NoteProblem = (what) => (error) =>
            Effect.sync(() => void problems.push(`${what}: ${errorText(error)}`))
          const cleanedRepos = yield* removeForgeRemoteOfEachProject(noteProblem)
          yield* removeForgeTokenAndContainer(noteProblem)
          yield* guard.removeHome(removeForgeData ? [] : [FORGE_DATA_ENTRY])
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
