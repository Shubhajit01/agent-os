import type { AgentName, ComputerSetup } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { ForgeTarget } from "../forge/index.ts"

/**
 * The guided setup: installs what this computer needs before the first project
 * (docs/setup.md). Use case over `GitInstaller`, `DockerDesktop`, `ForgeConnector`,
 * `AgentAdapters`, `AgentRuntime` and `Agents`.
 *
 * The install belongs to the daemon, not to the tab: a reload or a closed tab does not stop it. It
 * is in memory only. After a daemon restart the state comes from the computer again, and a new
 * install does only what is not ready.
 */
export class SetupInstaller extends Context.Service<
  SetupInstaller,
  {
    /** The state now, then each change, also one that did not come from the install. */
    readonly watch: Stream.Stream<ComputerSetup>
    /**
     * Starts the install in the background: git, each agent, and Docker then the forge, at the
     * same time. One that fails becomes `Failed` and does not stop the others, except a managed
     * forge, which needs Docker. One that installs already goes on as it is. With no `forge`, the
     * connected forge stays: a managed one starts again, the user's own is only checked again, and
     * when none is connected, the forge stays `Missing`. Docker is installed only for a managed
     * forge, never for the user's own. An agent with no login also signs in: its sign-in page
     * opens in the browser, and the line waits for the user.
     */
    readonly install: (choices: {
      readonly forge?: ForgeTarget
      readonly agents: ReadonlyArray<AgentName>
    }) => Effect.Effect<void>
    /** Interrupts every install. A half download is deleted; finished parts stay. */
    readonly stopInstall: Effect.Effect<void>
  }
>()("@agent-os/daemon/setup/SetupInstaller") {}
