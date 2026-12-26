import { Schema } from "effect"
import { AgentName } from "./Agent.ts"

// What this computer needs before the first project (docs/plans/guided-setup.md). Sent by
// `computerSetup.watch`; the setup wizard draws it.

/** The parts, in the order the wizard shows them. The forge needs Docker when Agent OS runs it. */
export const SetupPartName = Schema.Literals(["git", "docker", "forge", "codingAgent"])
export type SetupPartName = typeof SetupPartName.Type

/** What the user must do in a window that is not ours before the install can go on. */
export const SetupUserAction = Schema.Literals([
  /** Apple's own window for the command line tools, which hold git. */
  "FinishTheGitInstaller",
  /** Docker Desktop shows its terms at its first start. Only the user can accept them. */
  "AcceptTheDockerTerms",
])
export type SetupUserAction = typeof SetupUserAction.Type

/** What the install does for one part now. */
export const SetupWork = Schema.TaggedUnion({
  WaitingForPart: { part: SetupPartName },
  Downloading: { receivedBytes: Schema.Int, totalBytes: Schema.optionalKey(Schema.Int) },
  Installing: {},
  Starting: {},
  WaitingForUser: { action: SetupUserAction },
  InstallingAgentAdapter: { agent: AgentName },
  CheckingAgent: { agent: AgentName },
})
export type SetupWork = typeof SetupWork.Type

export const SetupPartState = Schema.TaggedUnion({
  Ready: {},
  /** `canInstall` false: this system has no install that Agent OS can run; the user does it. */
  Missing: { canInstall: Schema.Boolean },
  /** It is there, but it does not answer: Docker is not running, or the forge is down. */
  Stopped: {},
  InProgress: { work: SetupWork },
  /** The last install of this part failed. A new install tries again. */
  Failed: { reason: Schema.String },
})
export type SetupPartState = typeof SetupPartState.Type

export const SetupPart = Schema.Struct({ name: SetupPartName, state: SetupPartState })
export type SetupPart = typeof SetupPart.Type

/**
 * Every part this computer needs. No `docker` part when the connected forge is the user's own:
 * nothing needs Docker then.
 */
export const ComputerSetup = Schema.Struct({ parts: Schema.Array(SetupPart) })
export type ComputerSetup = typeof ComputerSetup.Type

/** True when a project can be added: every part is ready. */
export const computerIsReady = (setup: ComputerSetup): boolean =>
  setup.parts.every((part) => part.state._tag === "Ready")

/** True while the install runs for at least one part. */
export const setupIsInProgress = (setup: ComputerSetup): boolean =>
  setup.parts.some((part) => part.state._tag === "InProgress")
