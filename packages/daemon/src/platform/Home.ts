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
    /** `~/.agent-os/<project>/`: cache.sqlite, outbox.sqlite, runs/ */
    readonly projectDir: (project: string) => string
  }
>()("@agent-os/daemon/platform/Home") {}
