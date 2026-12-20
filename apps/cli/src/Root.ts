import { Command } from "effect/cli"
import { agent } from "./commands/Agents.ts"
import { daemon } from "./commands/Daemon.ts"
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

/** The `agent-os` command. Each command group has its own file in commands/. */
export const agentOs = Command.make("agent-os").pipe(
  Command.withDescription("Agent OS: a local daemon for coding agents."),
  Command.withSubcommands([
    setup,
    daemon,
    forge,
    init,
    projects,
    agent,
    req,
    tasks,
    scheduler,
    logs,
    discuss,
    settings,
    status,
    doctor,
    gitCredential,
  ]),
)
