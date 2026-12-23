import { Command } from "effect/cli"
import { agent } from "./commands/Agents.ts"
import { daemon, restartDaemonOfOtherVersion } from "./commands/Daemon.ts"
import { discuss } from "./commands/Discuss.ts"
import { doctor } from "./commands/Doctor.ts"
import { forge } from "./commands/Forge.ts"
import { gitCredential } from "./commands/GitCredential.ts"
import { init } from "./commands/Init.ts"
import { logs } from "./commands/Logs.ts"
import { projects } from "./commands/Projects.ts"
import { req } from "./commands/Requirements.ts"
import { scheduler } from "./commands/Scheduler.ts"
import { settings } from "./commands/Settings.ts"
import { setup } from "./commands/Setup.ts"
import { status } from "./commands/Status.ts"
import { tasks } from "./commands/Tasks.ts"
import { uninstall } from "./commands/Uninstall.ts"

/** A command group that calls the daemon: it first restarts a daemon of another version. */
const withDaemonOfThisVersion = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideEffectDiscard(command, restartDaemonOfOtherVersion)

/**
 * The `agent-os` command. Each command group has its own file in commands/. `setup`, `daemon`,
 * `status`, `doctor`, `git-credential` and `uninstall` do not restart the daemon: they set it up,
 * run it, show its version, serve a running attempt, or remove it.
 */
export const agentOs = Command.make("agent-os").pipe(
  Command.withDescription("Agent OS: a local daemon for coding agents."),
  Command.withSubcommands([
    setup,
    daemon,
    withDaemonOfThisVersion(forge),
    withDaemonOfThisVersion(init),
    withDaemonOfThisVersion(projects),
    withDaemonOfThisVersion(agent),
    withDaemonOfThisVersion(req),
    withDaemonOfThisVersion(tasks),
    withDaemonOfThisVersion(scheduler),
    withDaemonOfThisVersion(logs),
    withDaemonOfThisVersion(discuss),
    withDaemonOfThisVersion(settings),
    status,
    doctor,
    gitCredential,
    uninstall,
  ]),
)
