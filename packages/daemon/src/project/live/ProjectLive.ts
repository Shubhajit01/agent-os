import { Layer } from "effect"
import { GitCli } from "../../git/index.ts"
import { AppRunCommandsSqlite } from "./AppRunCommandsSqlite.ts"
import { AppRunsLive } from "./AppRunsLive.ts"
import { CommandsOfProjectsSqlite } from "./CommandsOfProjectsSqlite.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"
import { ProjectsLive } from "./ProjectsLive.ts"
import { ProjectsOfOlderAgentOsHaveNoGitRemote } from "./removeGitRemoteOfOlderAgentOs.ts"

/**
 * The project services of slice 3 part 1, wired: `Projects` on the git CLI and the `projects`
 * table, `CommandsOfProjects`, and the Run button (`AppRunCommands`, `AppRuns`). It also gives
 * `Git` and `ProjectRegistry` to the Layers built on it (task runs).
 * Needs `ForgeApi` and `ForgeConnectionStore` (from `ForgeLive`), `IdGenerator`, `SqlClient`
 * (`StateDatabaseSqlite`), `DaemonEvents`, and the platform (FileSystem, Path,
 * ChildProcessSpawner).
 */
export const ProjectLive = Layer.mergeAll(
  ProjectsLive,
  CommandsOfProjectsSqlite,
  ProjectsOfOlderAgentOsHaveNoGitRemote,
).pipe(
  Layer.provideMerge(AppRunsLive),
  Layer.provideMerge(AppRunCommandsSqlite),
  Layer.provideMerge(Layer.mergeAll(GitCli, ProjectRegistrySqlite)),
)
