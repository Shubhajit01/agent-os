import { Context } from "effect"

/**
 * The daemon's home folder on this device: `~/.agent-os`, or `AGENT_OS_HOME` when set.
 * Journey step 2. Every local file of the daemon lives under it.
 */
export class Home extends Context.Service<
  Home,
  {
    readonly root: string
    readonly socketPath: string
    readonly pidPath: string
    readonly logPath: string
    /** `~/.agent-os/projects/`: one record file per project. A readdir lists all projects. */
    readonly projectsDir: string
    /**
     * `~/.agent-os/projects/<project>.json`: the project record (ID, repo path, forge repo).
     * Agent OS writes nothing in the repo clone (docs/core-state.md).
     */
    readonly projectFile: (project: string) => string
  }
>()("@agent-os/daemon/platform/Home") {}
