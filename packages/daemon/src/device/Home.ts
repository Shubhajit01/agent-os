import { Context } from "effect"

/**
 * The daemon's home folder on this device: `~/.agent-os`, or `AGENT_OS_HOME` when set.
 * Journey step 2. Every local file of the daemon lives under it. Records (device, projects,
 * forge) are rows of `agent-os.sqlite` there, not files.
 */
export class Home extends Context.Service<
  Home,
  {
    readonly root: string
    readonly socketPath: string
    readonly pidPath: string
    readonly logPath: string
    /** The OS user's home folder (`$HOME`), when the environment has one. The repo picker starts here. */
    readonly userHome?: string
  }
>()("@agent-os/daemon/platform/Home") {}
