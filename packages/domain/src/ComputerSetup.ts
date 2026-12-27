import { Schema } from "effect"
import { AgentName } from "./Agent.ts"

// What this computer needs before the first project (docs/setup.md). Sent by
// `computerSetup.watch`; the setup wizard draws it.

/** The parts, in the order the wizard shows them. The forge needs Docker when Agent OS runs it. */
export const SetupPartName = Schema.Literals(["git", "docker", "forge"])
export type SetupPartName = typeof SetupPartName.Type

/** What the user must do in a window that is not ours before the install can go on. */
export const SetupUserAction = Schema.Literals([
  /** Apple's own window for the command line tools, which hold git. */
  "FinishTheGitInstaller",
  /** Docker Desktop shows its terms at its first start. Only the user can accept them. */
  "AcceptTheDockerTerms",
  /** The agent opened its sign-in page. */
  "SignInInTheBrowser",
])
export type SetupUserAction = typeof SetupUserAction.Type

/** What the install does for one part or one agent now. */
export const SetupWork = Schema.TaggedUnion({
  /** The managed forge starts after Docker runs. */
  WaitingForDocker: {},
  Downloading: { receivedBytes: Schema.Int, totalBytes: Schema.optionalKey(Schema.Int) },
  Installing: {},
  Starting: {},
  WaitingForUser: { action: SetupUserAction },
  /** Starts it once to see that it works. */
  Checking: {},
})
export type SetupWork = typeof SetupWork.Type

export const SetupPartState = Schema.TaggedUnion({
  Ready: {},
  /** `canInstall` false: this system has no install that Agent OS can run; the user does it. */
  Missing: { canInstall: Schema.Boolean },
  /**
   * It is there, but it does not answer: Docker is not running, or the forge is down. `canStart`
   * false: Agent OS cannot start it (Docker Engine on Linux, the user's own Gitea).
   */
  Stopped: { canStart: Schema.Boolean },
  /**
   * Only an agent: it is added and it starts, but it has no login, so it cannot answer.
   * `canSignIn` false: Agent OS does not know how to start its sign-in.
   */
  SignedOut: { canSignIn: Schema.Boolean },
  InProgress: { work: SetupWork },
  /** The last install failed, or the forge refuses its token. A new install tries again. */
  Failed: { reason: Schema.String },
})
export type SetupPartState = typeof SetupPartState.Type

export const SetupPart = Schema.Struct({ name: SetupPartName, state: SetupPartState })
export type SetupPart = typeof SetupPart.Type

/**
 * One agent that Agent OS knows (a preset) or that the user added. `Ready`: it is added, it starts,
 * and it has a login (or it cannot tell).
 */
export const SetupAgent = Schema.Struct({ name: AgentName, state: SetupPartState })
export type SetupAgent = typeof SetupAgent.Type

/**
 * What this computer needs. No `docker` part when the connected forge is the user's own: nothing
 * needs Docker then.
 */
export const ComputerSetup = Schema.Struct({
  parts: Schema.Array(SetupPart),
  agents: Schema.Array(SetupAgent),
})
export type ComputerSetup = typeof ComputerSetup.Type

/** `undefined` for a part that this computer does not need. */
export const stateOfPart = (
  { parts }: Pick<ComputerSetup, "parts">,
  wanted: SetupPartName,
): SetupPartState | undefined => parts.find(({ name }) => name === wanted)?.state

/**
 * True when a project can be added: every part is ready, and at least one agent. A second agent
 * that failed does not hold the user back.
 */
export const computerIsReady = (setup: ComputerSetup): boolean =>
  setup.parts.every((part) => part.state._tag === "Ready") &&
  setup.agents.some((agent) => agent.state._tag === "Ready")

/** True while the install runs for at least one part or agent. */
export const setupIsInProgress = (setup: ComputerSetup): boolean =>
  [...setup.parts, ...setup.agents].some(({ state }) => state._tag === "InProgress")
