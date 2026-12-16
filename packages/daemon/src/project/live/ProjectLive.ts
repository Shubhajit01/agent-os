import { Layer } from "effect"
import { GitCli } from "../../git/index.ts"
import { ProjectStoreSqlite } from "./ProjectStoreSqlite.ts"
import { ProjectsLive } from "./ProjectsLive.ts"

/**
 * The project services of slice 3 part 1, wired: `Projects` on the git CLI and the `projects`
 * table. Needs `ForgeApi` and `ForgeConnectionStore` (from `ForgeLive`), `IdGenerator`, `Store`,
 * `SqlClient` (`StateDatabaseSqlite`), and the platform (FileSystem, Path, ChildProcessSpawner).
 */
export const ProjectLive = ProjectsLive.pipe(Layer.provide([GitCli, ProjectStoreSqlite]))
