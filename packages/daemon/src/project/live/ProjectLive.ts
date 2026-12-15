import { Layer } from "effect"
import { GitCli } from "../../git/index.ts"
import { ProjectStoreLive } from "./ProjectStoreLive.ts"
import { ProjectsLive } from "./ProjectsLive.ts"

/**
 * The project services of slice 3 part 1, wired: `Projects` on the git CLI and the project record files.
 * Needs `ForgeApi` and `ForgeConnectionStore` (from `ForgeLive`), `IdGenerator`, `DeviceGuard`,
 * `Home`, and the platform (FileSystem, Path, ChildProcessSpawner).
 */
export const ProjectLive = ProjectsLive.pipe(Layer.provide([GitCli, ProjectStoreLive]))
