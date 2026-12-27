import type {
  DaemonCallError,
  DaemonStartFailed,
  DatabaseFromNewerAgentOs,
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
  | DaemonCallError
  | DaemonStartFailed
  | HomeNotSetUp
  | HomeNotOurs
  | GuardError
  | DatabaseFromNewerAgentOs
  | ApiError

const DISCARDED_DRAFT =
  'This draft was discarded, and it does not come back. Add a new one: agent-os req add "<text>"'

const DATABASE_NEXT_STEP =
  "Nothing was changed. If another agent-os command is running, wait and run this command again. If not, check the free disk space and that you own the file."

/**
 * The next step for each daemon error code. `ApiError.code` is the daemon error tag;
 * `ApiError.message` is the daemon's own words. `root` is the Agent OS home folder.
 */
export const explainApiError = (error: ApiError, root: string): string => {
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
    case "NotAGitRepo":
      return "This folder is not in a git repo. Run git init, or cd into the repo."
    case "NoCommits":
      return "The repo has no commit yet. Make a first commit, then run agent-os init again."
    case "DetachedHead":
      return "HEAD is not on a branch. Check out a branch (git switch <branch>), then run agent-os init again."
    case "GitRemoteTaken":
      return `The repo has a git remote named agent-os that points somewhere else (${error.message}). Agent OS does not change it. Remove or rename it, then run agent-os init again.`
    case "PushRejected":
      return `The forge repo has commits that this branch does not have (${error.message}). Agent OS never force-pushes. Pull or merge them, then run agent-os init again.`
    case "ProjectAlreadyInitialized":
      return `This repo is already a project (${error.message}). It cannot get another name or forge repo.`
    case "AgentAlreadyExists":
      return `An agent with this name is already added (${error.message}). See: agent-os agent list`
    case "AgentNotFound":
      return `No such agent (${error.message}). See: agent-os agent list. To add one: agent-os agent add claude`
    case "AgentAuthRequired":
      return `The agent needs a login (${error.message}). Log in with the agent's own tool (such as claude), then try again.`
    case "AgentUsageLimitReached":
      return `The agent reached its usage limit (${error.message}). Try again after it resets.`
    case "AdapterInstallFailed":
      return `${error.message}\nNothing was saved.`
    case "AgentStartError":
      return `The agent's ACP adapter did not start: ${error.message}\nNothing was saved.`
    case "AgentProtocolError":
      return `The agent's adapter did not answer as ACP 1 expects: ${error.message}\nNothing was saved.`
    case "RequirementNotFound":
      return "No requirement with this ID in this project. See: agent-os req list"
    case "RequirementLocked":
      return error.message.includes("status discarded")
        ? DISCARDED_DRAFT
        : 'This requirement is locked: it never changes. For a change: agent-os req change <id> "<what changes>"'
    case "NotStructured":
      return 'The agent has not written the structured form yet. Chat more: agent-os req chat <id> "<text>"'
    case "RequirementNotLocked":
      return error.message.includes("status draft")
        ? "This requirement is a draft. Refine it until it has a structured form, then lock it: agent-os req lock <id>"
        : error.message.includes("status replaced") || error.message.includes("status cancelled")
          ? "This requirement was replaced or cancelled: it is not planned. See: agent-os req list"
          : error.message.includes("status discarded")
            ? DISCARDED_DRAFT
            : 'This requirement has tasks already. For a change: agent-os req change <id> "<what changes>"'
    case "RequirementCannotBeReplaced":
      return error.message.includes("status draft")
        ? 'This requirement is still a draft. Chat more instead: agent-os req chat <id> "<text>"'
        : error.message.includes("status done")
          ? 'This requirement is done. For more work, add a new requirement: agent-os req add "<text>"'
          : error.message.includes("status discarded")
            ? DISCARDED_DRAFT
            : "This requirement was replaced or cancelled already. Change the newest one: agent-os req list"
    case "RequirementHasDependents":
      return `Tasks of other requirements wait for this requirement's work: ${error.message}\nCancel or change those requirements first, or change this one: agent-os req change <id> "<what changes>"`
    case "PlanInProgress":
      return "A plan is running in this project. Wait for it to end, then try again."
    case "PlanNotWaitingForApproval":
      return "This requirement's plan does not wait for your approval."
    case "InvalidPlan":
      return `The agent's plan breaks a rule: ${error.message}\nNothing was saved. Run agent-os req plan <id> again.`
    case "TaskNotFound":
      return "No task with this ID in this project. See: agent-os tasks"
    case "TaskCannotBeRetried":
      return `${error.message}. See: agent-os tasks`
    case "InvalidSetting":
      return `Not a valid value: ${error.message}\nNothing was changed. See: agent-os settings`
    case "ClaimLost":
      return "This device does not run this task now, so git gets no forge access for it."
    case "NotTheForge":
      return `${error.message}. Agent OS gives git access only to the project's own forge.`
    case "DiscussionNotFound":
      return "No open question with this ID in this project. See: agent-os discuss"
    case "ProjectNotFound":
      return "No project with this ID on this device. See: agent-os projects"
    case "StateError":
      return `Cannot read or write the Agent OS database (${root}/agent-os.sqlite): ${error.message}\n${DATABASE_NEXT_STEP}`
    case "ForgeApiError":
      return `The forge call failed: ${error.message}\nNothing is lost: run the command again when the forge works.`
    case "GitError":
      return `git failed: ${error.message}`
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
    case "DatabaseFromNewerAgentOs":
      return userError(`${error.message}\nThe database files are in ${root}.`, error)
    case "ApiError":
      return userError(explainApiError(error, root), error)
  }
}

const KNOWN = new Set<string>([
  "DaemonNotRunning",
  "DaemonUnreachable",
  "DaemonStartFailed",
  "HomeNotSetUp",
  "HomeNotOurs",
  "GuardError",
  "DatabaseFromNewerAgentOs",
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
