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
    /** `~/.agent-os/projects/`: one symlink per project. A readdir lists all projects. */
    readonly projectsDir: string
    /**
     * `~/.agent-os/projects/<project>`: a symlink to `<repo>/.agent-os/`, which holds the
     * project's `project.json`. The Core state is in `~/.agent-os/agent-os.sqlite`, not in the
     * clone (docs/core-state.md); a later init PR moves `project.json` out of the clone too.
     */
    readonly projectDir: (project: string) => string
  }
>()("@agent-os/daemon/platform/Home") {}
