import {
  type DaemonCallError,
  DaemonClient,
  DaemonProcess,
  type DaemonStartFailed,
  DeviceGuard,
  DOCTOR_TOOLS,
  type GuardError,
  Home,
  type HomeNotOurs,
  type HomeNotSetUp,
  runDaemon,
  ToolProbe,
} from "@agent-os/daemon"
import { Console, DateTime, Effect } from "effect"
import { CliError, Command, Flag, Prompt } from "effect/cli"

/** A failure the CLI shows as one clear message (exit code 1). */
const userError = (message: string, cause?: unknown) =>
  new CliError.UserError({ cause, userMessage: message })

type Known = DaemonCallError | DaemonStartFailed | HomeNotSetUp | HomeNotOurs | GuardError

/** Turns our tagged errors into messages with the next step for the user. */
const explain = (socketPath: string, root: string) => (error: Known) => {
  switch (error._tag) {
    case "DaemonNotRunning":
      return userError(`The daemon is not running (${socketPath}). Run: agent-os daemon start`)
    case "DaemonUnreachable":
      return userError(`The daemon did not answer: ${error.message}`, error)
    case "DaemonStartFailed":
      return userError(
        `The daemon did not start: ${error.reason}.${error.logTail ? `\n${error.logTail}` : ""}`,
        error,
      )
    case "HomeNotSetUp":
      return userError(`Agent OS is not set up on this device (${root}). Run: agent-os setup`)
    case "HomeNotOurs":
      return userError(
        `${root} exists and was not made by Agent OS. Run: agent-os setup (it asks to adopt it)`,
      )
    case "GuardError":
      return userError(`Cannot check ${root}: ${error.message}`, error)
  }
}

const KNOWN = new Set<string>([
  "DaemonNotRunning",
  "DaemonUnreachable",
  "DaemonStartFailed",
  "HomeNotSetUp",
  "HomeNotOurs",
  "GuardError",
])
const isKnown = (e: unknown): e is Known =>
  typeof e === "object" && e !== null && "_tag" in e && KNOWN.has(String(e._tag))

const withExplain = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const home = yield* Home
    const toUser = explain(home.socketPath, home.root)
    return yield* effect.pipe(
      Effect.mapError((e) => (isKnown(e) ? toUser(e) : (e as Exclude<E, Known>))),
    )
  })

// agent-os setup [--yes]
const yes = Flag.Boolean("yes").pipe(
  Flag.withAlias("y"),
  Flag.withDefault(false),
  Flag.withDescription("Do not ask; for scripts."),
)

const adoptFlag = Flag.Boolean("adopt").pipe(
  Flag.withDefault(false),
  Flag.withDescription("With --yes: also take over a folder that Agent OS did not make."),
)

const setup = Command.make("setup", { yes, adopt: adoptFlag }, ({ yes, adopt: adoptAllowed }) =>
  Effect.gen(function* () {
    const home = yield* Home
    const guard = yield* DeviceGuard
    const state = yield* guard.state
    if (state === "ready") return yield* Console.log(`Agent OS is already set up in ${home.root}.`)
    const adopt = state === "foreign"
    if (yes && adopt && !adoptAllowed) {
      return yield* userError(
        `${home.root} exists and was not made by Agent OS. To use it, run: agent-os setup --yes --adopt`,
      )
    }
    if (!yes) {
      // biome-ignore lint/style/noRestrictedGlobals: effect/cli has no TTY check; Prompt needs a terminal
      if (!process.stdin.isTTY) {
        return yield* userError(
          `No terminal to ask in. Run: agent-os setup --yes${adopt ? " --adopt" : ""}`,
        )
      }
      const message = adopt
        ? `${home.root} exists and was not made by Agent OS. Use it for Agent OS?`
        : `Agent OS will create ${home.root}. Continue?`
      const ok = yield* Prompt.run(Prompt.Confirm({ message, initial: false }))
      if (!ok) return yield* Console.log("Nothing changed.")
    }
    yield* guard.setup({
      via: yes ? "flag" : "prompt",
      at: yield* DateTime.now,
      adoptExisting: adopt,
    })
    yield* Console.log(`Agent OS is set up in ${home.root}. Next: agent-os daemon start`)
  }).pipe(
    Effect.catchTag("RealHomeInTests", (e) =>
      Effect.fail(userError(`Refused: tests must not use the real ${e.root}.`)),
    ),
    withExplain,
  ),
).pipe(Command.withDescription("Create the Agent OS home folder on this device (asks first)."))

// agent-os daemon start | stop | run
const start = Command.make("start", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const started = yield* (yield* DaemonProcess).start
      yield* Console.log(
        started.alreadyRunning
          ? `The daemon is already running (pid ${started.pid}).`
          : `The daemon started (pid ${started.pid}).`,
      )
    }),
  ),
).pipe(Command.withDescription("Start the daemon in the background."))

const stop = Command.make("stop", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      if (!(yield* client.isRunning)) return yield* Console.log("The daemon is not running.")
      yield* client.shutdown
      yield* Console.log("The daemon stopped.")
    }),
  ),
).pipe(Command.withDescription("Stop the daemon."))

const run = Command.make("run", {}, () => runDaemon).pipe(
  Command.withDescription("Run the daemon in the foreground (start uses this)."),
)

const daemon = Command.make("daemon").pipe(
  Command.withDescription("Start, stop or run the local daemon."),
  Command.withSubcommands([start, stop, run]),
)

// agent-os status
const status = Command.make("status", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const s = yield* (yield* DaemonClient).status
      yield* Console.log(
        [
          `daemon   running, pid ${s.pid}, version ${s.version}`,
          `since    ${DateTime.formatIso(s.startedAt)}`,
          `device   ${s.deviceName} (${s.deviceId})`,
          `home     ${s.home}`,
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Show the daemon and this device."))

// agent-os doctor: works before setup and without the daemon (journey step 1).
const doctor = Command.make("doctor", {}, () =>
  Effect.gen(function* () {
    const probe = yield* ToolProbe
    const tools = yield* Effect.forEach(
      DOCTOR_TOOLS,
      (tool) => Effect.map(probe.find(tool.name), (info) => ({ ...tool, ...info })),
      { concurrency: "unbounded" },
    )
    for (const t of tools) {
      const mark = t.path ? "ok  " : t.required ? "FAIL" : "--  "
      const where = t.path ? `${t.path}${t.version ? ` (${t.version})` : ""}` : "not found"
      yield* Console.log(`${mark} ${t.name.padEnd(18)} ${where}${t.required ? "" : "  optional"}`)
    }
    const guard = yield* (yield* DeviceGuard).state.pipe(Effect.orElseSucceed(() => "unknown"))
    const running = yield* (yield* DaemonClient).isRunning
    yield* Console.log(`home     ${guard === "ready" ? "set up" : `${guard}: run agent-os setup`}`)
    yield* Console.log(`daemon   ${running ? "running" : "not running"}`)
    if (tools.some((t) => t.required && !t.path)) {
      return yield* userError("A required tool is missing.")
    }
  }),
).pipe(Command.withDescription("Check the tools Agent OS needs on this device."))

export const agentOs = Command.make("agent-os").pipe(
  Command.withDescription("Agent OS: a local daemon for coding agents."),
  Command.withSubcommands([setup, daemon, status, doctor]),
)
