import type {
  DaemonCallError,
  DaemonStartFailed,
  GuardError,
  HomeNotOurs,
  HomeNotSetUp,
} from "@agent-os/daemon"
import { Home, TOKEN_SCOPES } from "@agent-os/daemon"
import type { ApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { CliError } from "effect/cli"

/** A failure the CLI shows as one clear message (exit code 1). */
export const userError = (message: string, cause?: unknown) =>
  new CliError.UserError({ cause, userMessage: message })

type Known =
  DaemonCallError | DaemonStartFailed | HomeNotSetUp | HomeNotOurs | GuardError | ApiError

/**
 * The next step for each forge error code. `ApiError.code` is the daemon error tag;
 * `ApiError.message` is the daemon's own words.
 */
const explainForge = (error: ApiError): string => {
  switch (error.code) {
    case "ForgeNotConnected":
      return "No forge is connected. Run: agent-os forge setup"
    case "ForgeAlreadyConnected":
      return `This device is already connected to a forge (${error.message}). To change it, run: agent-os forge disconnect`
    case "DockerUnavailable":
      return `The local forge needs Docker: ${error.message}\nStart Docker and try again, or connect your own Gitea: agent-os forge setup --url <url>`
    case "LocalForgeContainerError":
      return `The local Gitea did not work: ${error.message}\nSee: docker logs agent-os-gitea`
    case "ForgeUnreachable":
      return `No forge answered: ${error.message}\nCheck the URL. Nothing was saved.`
    case "ForgeAuthFailed":
      return `The forge did not accept the token: ${error.message}\nMake a token with only these scopes: ${TOKEN_SCOPES.join(", ")}. Nothing was saved.`
    case "ForgeConnectionStoreError":
      return `Cannot read or save the forge connection: ${error.message}`
    default:
      return `${error.code}: ${error.message}`
  }
}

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
    case "ApiError":
      return userError(explainForge(error), error)
  }
}

const KNOWN = new Set<string>([
  "DaemonNotRunning",
  "DaemonUnreachable",
  "DaemonStartFailed",
  "HomeNotSetUp",
  "HomeNotOurs",
  "GuardError",
  "ApiError",
])
const isKnown = (e: unknown): e is Known =>
  typeof e === "object" && e !== null && "_tag" in e && KNOWN.has(String(e._tag))

/** Runs a command and explains our known errors; other errors pass as they are. */
export const withExplain = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const home = yield* Home
    const toUser = explain(home.socketPath, home.root)
    return yield* effect.pipe(
      Effect.mapError((e) => (isKnown(e) ? toUser(e) : (e as Exclude<E, Known>))),
    )
  })
