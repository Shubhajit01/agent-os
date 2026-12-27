import { DaemonClient, Home, STATE_FILE, TOKEN_SCOPES } from "@agent-os/daemon"
import { type ForgeStatus, ForgeUrl } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { Console, DateTime, Effect, Option, Redacted, Schema, Stdio, Stream } from "effect"
import { Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"

/** The lines of `forge status`, and the forge part of `agent-os status`. */
export const forgeLines = (s: ForgeStatus): Array<string> => {
  const c = s.connection
  const h = s.health
  const health = !h.reachable
    ? `NOT REACHABLE: ${h.problem ?? "no answer"}`
    : !h.authenticated
      ? `TOKEN NOT ACCEPTED: ${h.problem ?? "unauthorized"}`
      : `ok${h.serverVersion ? `, Gitea ${h.serverVersion}` : ""}`
  return [
    `forge    ${c.provider} ${c.mode} at ${c.url}, user ${c.user}`,
    `health   ${health}`,
    ...(s.localForge ? [`local    process ${s.localForge}`] : []),
    `since    ${DateTime.formatIso(c.connectedAt)}`,
  ]
}

/** Reads the whole of stdin as the token. The token never is a command argument. */
const tokenFromStdin = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio
  const text = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString)
  return Redacted.make(text.trim())
})

/** Asks for the token on the terminal. Typed text does not show. */
const tokenFromPrompt = Effect.gen(function* () {
  yield* Console.log(
    `Make a token in Gitea (Settings, Applications) with only these scopes: ${TOKEN_SCOPES.join(", ")}.`,
  )
  const secret = yield* Prompt.run(Prompt.Hidden({ message: "Token (not shown):" }))
  return Redacted.make(String(Redacted.value(secret)).trim())
})

const url = Flag.String("url").pipe(
  Flag.optional,
  Flag.withDescription(
    "Connect a Gitea that you run. Without it, Agent OS runs a local Gitea process on this device.",
  ),
)

const tokenStdin = Flag.Boolean("token-stdin").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "With --url: read the token from stdin (for scripts). Never pass it as a flag.",
  ),
)

// agent-os forge setup [--url <url> [--token-stdin]]
const setup = Command.make("setup", { url, tokenStdin }, ({ url, tokenStdin }) =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      let target: ForgeTarget
      if (Option.isNone(url)) {
        if (tokenStdin) return yield* userError("--token-stdin needs --url.")
        target = { _tag: "Managed" }
        yield* Console.log(
          "Starting local Gitea on this device. The first time, it downloads the Gitea binary: this can take a moment.",
        )
      } else {
        const forgeUrl = url.value.replace(/\/+$/, "")
        if (!Schema.is(ForgeUrl)(forgeUrl)) {
          return yield* userError(`Not an http(s) URL: ${url.value}`)
        }
        let token: Redacted.Redacted<string>
        if (tokenStdin) token = yield* tokenFromStdin
        else if (yield* (yield* Stdio.Stdio).stdinIsTerminal) token = yield* tokenFromPrompt
        else
          return yield* userError(
            "No terminal to ask for the token. Pipe it in: agent-os forge setup --url <url> --token-stdin",
          )
        if (Redacted.value(token).length === 0) return yield* userError("The token is empty.")
        target = { _tag: "External", url: forgeUrl, token }
      }
      const status = yield* client.forgeSetup({ provider: "gitea", target })
      const home = yield* Home
      yield* Console.log(
        [
          ...forgeLines(status),
          `Connected. The connection is in ${home.root}/${STATE_FILE}; the token is in the secret store, not in that file.`,
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Connect this device to a forge (Gitea)."))

// agent-os forge status
const status = Command.make("status", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const s = yield* (yield* DaemonClient).forgeStatus
      yield* Console.log(forgeLines(s).join("\n"))
    }),
  ),
).pipe(Command.withDescription("Show the forge of this device and check it now."))

// agent-os forge disconnect
const disconnect = Command.make("disconnect", {}, () =>
  withExplain(
    Effect.gen(function* () {
      yield* (yield* DaemonClient).forgeDisconnect
      yield* Console.log(
        "Disconnected. The token is deleted. A local Gitea is stopped; its data is kept.",
      )
    }),
  ),
).pipe(Command.withDescription("Forget the forge and delete its token. Keeps the forge data."))

export const forge = Command.make("forge").pipe(
  Command.withDescription("Connect, check or disconnect the forge (Gitea)."),
  Command.withSubcommands([setup, status, disconnect]),
)
