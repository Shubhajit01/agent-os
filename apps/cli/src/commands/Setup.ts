import { DeviceGuard, Home } from "@agent-os/daemon"
import { Console, DateTime, Effect, Stdio } from "effect"
import { Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { secretsStep } from "./SetupSecrets.ts"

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

export const setup = Command.make(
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
