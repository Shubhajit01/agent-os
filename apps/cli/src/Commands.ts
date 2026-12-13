import {
  DaemonClient,
  DaemonProcess,
  DeviceGuard,
  DOCTOR_TOOLS,
  Home,
  runDaemon,
  ToolProbe,
} from "@agent-os/daemon"
import { Console, DateTime, Effect, Stdio } from "effect"
import { Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "./Explain.ts"
import { forge, forgeLines } from "./Forge.ts"
import { secretsStep } from "./Secrets.ts"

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

const fileSecretsFlag = Flag.Boolean("file-secrets").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Allow secrets in files only you can read (0600), when no OS secret manager answers.",
  ),
)

const setup = Command.make(
  "setup",
  { yes, adopt: adoptFlag, fileSecrets: fileSecretsFlag },
  ({ yes, adopt: adoptAllowed, fileSecrets }) =>
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const state = yield* guard.state
      if (state === "ready") {
        yield* Console.log(`Agent OS is already set up in ${home.root}.`)
        return yield* secretsStep({ fileSecrets, yes })
      }
      const adopt = state === "foreign"
      if (yes && adopt && !adoptAllowed) {
        return yield* userError(
          `${home.root} exists and was not made by Agent OS. To use it, run: agent-os setup --yes --adopt`,
        )
      }
      if (!yes) {
        // Prompt needs a terminal.
        if (!(yield* (yield* Stdio.Stdio).stdinIsTerminal)) {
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
      yield* Console.log(`Agent OS is set up in ${home.root}.`)
      yield* secretsStep({ fileSecrets, yes })
      yield* Console.log("Next: agent-os daemon start, then agent-os forge setup")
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
      const client = yield* DaemonClient
      const s = yield* client.status
      yield* Console.log(
        [
          `daemon   running, pid ${s.pid}, version ${s.version}`,
          `since    ${DateTime.formatIso(s.startedAt)}`,
          `device   ${s.deviceName} (${s.deviceId})`,
          `home     ${s.home}`,
        ].join("\n"),
      )
      // The forge part never fails the command: a problem is a line.
      const forgeStatus = yield* client.forgeStatus.pipe(Effect.result)
      if (forgeStatus._tag === "Success") {
        yield* Console.log(forgeLines(forgeStatus.success).join("\n"))
      } else if (
        forgeStatus.failure._tag === "ApiError" &&
        forgeStatus.failure.code === "ForgeNotConnected"
      ) {
        yield* Console.log("forge    not connected: run agent-os forge setup")
      } else {
        yield* Console.log(`forge    unknown: ${forgeStatus.failure.message}`)
      }
    }),
  ),
).pipe(Command.withDescription("Show the daemon, this device and its forge."))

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
  Command.withSubcommands([setup, daemon, forge, status, doctor]),
)
