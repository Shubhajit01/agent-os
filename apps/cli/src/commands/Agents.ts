import { DaemonClient } from "@agent-os/daemon"
import { AGENT_PRESETS, type Agent, AgentName, launchName } from "@agent-os/domain"
import { ApiError } from "@agent-os/protocol"
import { Console, Effect, Option, Schema, Stdio } from "effect"
import { Argument, Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"

const NAME_RULE = "lower case letters, digits and -, starting with a letter"

/** The program that answered and its version; `, ACP <n>` for an ACP agent. */
const adapter = (a: Agent) =>
  [a.adapterName ?? launchName(a.launch), a.adapterVersion]
    .filter((s) => s !== undefined)
    .join(" ") + (a.protocolVersion === undefined ? "" : `, ACP ${a.protocolVersion}`)

/** How Agent OS starts the agent: the ACP command line, or the SDK driver. */
const launchText = (a: Agent) =>
  a.launch._tag === "Acp" ? [a.launch.command, ...a.launch.args].join(" ") : launchName(a.launch)

const line = (a: Agent) =>
  `${a.name}${a.isDefault ? " (default)" : ""}  ${launchText(a)}  ${adapter(a)}`

const agentName = (name: string) =>
  Schema.is(AgentName)(name)
    ? Effect.succeed(name)
    : Effect.fail(userError(`Not an agent name: ${name} (${NAME_RULE}).`))

const command = Flag.String("command").pipe(
  Flag.optional,
  Flag.withDescription(
    `The ACP adapter to start. Default for ${Object.keys(AGENT_PRESETS).join(", ")}: its known adapter.`,
  ),
)

const installAdapter = Flag.Boolean("install-adapter").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "For claude or codex: when the ACP adapter is missing, Agent OS installs it in its home folder.",
  ),
)

const adapterIsNotInstalled = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.code === "AdapterNotInstalled"

/**
 * The preset's adapter is missing: in a terminal, the same yes or no as `agent-os setup`; with no
 * terminal, the flag to use. `undefined`: the user said no.
 */
const askThenInstallAdapterAndAdd = <E>(
  name: AgentName,
  missing: ApiError,
  installAndAdd: () => Effect.Effect<Agent, E>,
) =>
  Effect.gen(function* () {
    if (!(yield* (yield* Stdio.Stdio).stdinIsTerminal)) {
      return yield* userError(
        `${missing.message} To let Agent OS install it in its home folder, run: agent-os agent add ${name} --install-adapter`,
      )
    }
    const yes = yield* Prompt.run(
      Prompt.Confirm({
        message: `${missing.message} Install it now? Agent OS downloads it from npm into its home folder.`,
        initial: false,
      }),
    )
    if (!yes) return undefined
    yield* Console.log("Installing. This can take a minute.")
    return yield* installAndAdd()
  })

// agent-os agent add <name> [--command <cmd>] [--install-adapter] [-- <args>...]
const add = Command.make(
  "add",
  {
    name: Argument.String("name"),
    command,
    installAdapter,
    args: Argument.String("args").pipe(Argument.variadic()),
  },
  ({ name, command, installAdapter, args }) =>
    withExplain(
      Effect.gen(function* () {
        const valid = yield* agentName(name)
        if (Option.isNone(command) && args.length > 0)
          return yield* userError("Adapter arguments need --command.")
        const launch = Option.match(command, {
          onNone: () => undefined,
          onSome: (c) => ({ _tag: "Acp" as const, command: c, args }),
        })
        const client = yield* DaemonClient
        const added = yield* client
          .agentAdd(valid, launch, installAdapter)
          .pipe(
            Effect.catchIf(adapterIsNotInstalled, (missing) =>
              askThenInstallAdapterAndAdd(valid, missing, () =>
                client.agentAdd(valid, launch, true),
              ),
            ),
          )
        if (added === undefined) return yield* Console.log("Nothing changed.")
        yield* Console.log(
          `Added ${added.name} (${adapter(added)})${added.isDefault ? ", the default agent" : ""}.`,
        )
      }),
    ),
).pipe(
  Command.withDescription(
    "Add a coding agent: Agent OS starts its ACP adapter once to check it, then saves it.",
  ),
)

const list = Effect.gen(function* () {
  const all = yield* (yield* DaemonClient).agentList
  if (all.length === 0) return yield* Console.log("No agents. Add one: agent-os agent add claude")
  yield* Console.log(all.map(line).join("\n"))
})

// agent-os agent list
const listCommand = Command.make("list", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the coding agents of this device."),
)

// agent-os agent remove <name>
const remove = Command.make("remove", { name: Argument.String("name") }, ({ name }) =>
  withExplain(
    Effect.gen(function* () {
      const valid = yield* agentName(name)
      yield* (yield* DaemonClient).agentRemove(valid)
      yield* Console.log(`Removed ${valid}. The adapter stays installed.`)
    }),
  ),
).pipe(Command.withDescription("Remove a coding agent from this device."))

// agent-os agent: the list
export const agent = Command.make("agent", {}, () => withExplain(list)).pipe(
  Command.withDescription("Add, list and remove the coding agents of this device."),
  Command.withSubcommands([add, listCommand, remove]),
)
