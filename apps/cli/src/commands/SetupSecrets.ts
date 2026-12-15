import {
  DaemonClient,
  Home,
  SECRETS_DIR,
  SecretBackendChoice,
  StateDatabaseSqlite,
} from "@agent-os/daemon"
import { Console, DateTime, Effect, Option, Stdio } from "effect"
import { Prompt } from "effect/cli"

/**
 * The secret step of `agent-os setup`. Secrets (the forge token) go to the OS secret manager.
 * Only when it does not answer (Linux without libsecret), files are an option, and only when
 * the user agrees: `--file-secrets`, or yes at the prompt. Agent OS never picks files alone.
 * The consent is a row of the state database; it runs after the home folder is set up.
 */
export const secretsStep = (options: { readonly fileSecrets: boolean; readonly yes: boolean }) =>
  Effect.gen(function* () {
    const home = yield* Home
    const choice = yield* SecretBackendChoice.state
    const folder = `${home.root}/${SECRETS_DIR}`
    if (choice.keychain) return yield* Console.log("Secrets: in the OS secret manager.")
    if (Option.isSome(choice.fileConsent)) {
      const at = DateTime.formatIso(choice.fileConsent.value.at)
      return yield* Console.log(`Secrets: in files only you can read, in ${folder} (agreed ${at}).`)
    }

    let via: "flag" | "prompt" | undefined
    if (options.fileSecrets) via = "flag"
    else if (!options.yes && (yield* (yield* Stdio.Stdio).stdinIsTerminal)) {
      const ok = yield* Prompt.run(
        Prompt.Confirm({
          message: `No OS secret manager answers (on Linux, install libsecret). Keep secrets in files only you can read (0600) in ${folder}?`,
          initial: false,
        }),
      )
      if (ok) via = "prompt"
    }
    if (via === undefined) {
      return yield* Console.log(
        "Secrets: no OS secret manager answers, and files are not allowed. The forge cannot save its token.\nInstall libsecret, or run: agent-os setup --file-secrets",
      )
    }
    yield* SecretBackendChoice.allowFiles({ via, at: yield* DateTime.now })
    yield* Console.log(`Secrets: in files only you can read, in ${folder}.`)
    // The daemon picks the secret store when it starts.
    if (yield* (yield* DaemonClient).isRunning) {
      yield* Console.log(
        "Restart the daemon to use it: agent-os daemon stop, then agent-os daemon start",
      )
    }
  }).pipe(Effect.provide(StateDatabaseSqlite))
