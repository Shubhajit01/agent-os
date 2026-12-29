import {
  type AgentName,
  type ComputerSetup,
  computerIsReady,
  type SetupPartState,
  setupIsInProgress,
  stateOfPart,
} from "@agent-os/domain"
import type { ForgeTarget, SetupChoices } from "@agent-os/protocol"

/** What the Setup page is for now. */
export type SetupPhase = "Choosing" | "Installing" | "Finished"

export const phaseOfSetup = (setup: ComputerSetup): SetupPhase => {
  if (setupIsInProgress(setup)) return "Installing"
  return computerIsReady(setup) ? "Finished" : "Choosing"
}

/** What the page asks about the forge. */
export type ForgeQuestion =
  | "WhichForge"
  /** Their own Gitea is connected, but it refuses the token. The same address takes a new one. */
  | "NewToken"
  | "Nothing"

export const forgeQuestionOf = (setup: ComputerSetup): ForgeQuestion => {
  const forge = stateOfPart(setup, "forge")?._tag
  if (forge !== "Missing" && forge !== "Failed") return "Nothing"
  return setup.forgeMode === "external" ? "NewToken" : "WhichForge"
}

/** What the user chose on the page. `forge` is `undefined` while the address or token is missing. */
export interface ChoicesOnThePage {
  readonly forge: ForgeTarget | undefined
  readonly agents: ReadonlyArray<AgentName>
}

export const onlyTheUserCanDoIt = (state: SetupPartState) =>
  (state._tag === "Missing" && !state.canInstall) ||
  (state._tag === "Stopped" && !state.canStart) ||
  state._tag === "SignedOut"

const isInstalledAgent = (state: SetupPartState) =>
  state._tag === "Ready" || state._tag === "SignedOut"

/** What "Install" asks the daemon for, or `undefined` while something is missing for it. */
export const choicesToInstall = (
  setup: ComputerSetup,
  { forge, agents }: ChoicesOnThePage,
): SetupChoices | undefined => {
  const hasAnAgent = agents.length > 0 || setup.agents.some(({ state }) => isInstalledAgent(state))
  if (!hasAnAgent || setup.parts.some(({ state }) => onlyTheUserCanDoIt(state))) return undefined
  if (forgeQuestionOf(setup) === "Nothing") return { agents }
  return forge === undefined ? undefined : { forge, agents }
}

/** Every needed part and an agent are there, though something may be stopped or signed out. */
export const everythingIsInstalled = (setup: ComputerSetup) =>
  setup.parts.every(({ state }) => state._tag !== "Missing") &&
  setup.agents.some(({ state }) => isInstalledAgent(state))

/** Everything runs; only the user's login to an agent is missing. */
export const onlyTheSignInIsLeft = (setup: ComputerSetup) =>
  setup.parts.every(({ state }) => state._tag === "Ready") &&
  setup.agents.some(({ state }) => state._tag === "SignedOut") &&
  setup.agents.every(({ state }) => state._tag !== "Ready")

const canBeStarted = (state: SetupPartState | undefined) =>
  state?._tag === "Stopped" && state.canStart

/**
 * The main button says what it does: install, start what is stopped, or try a failed part again.
 * `undefined`: nothing is left that Agent OS can do, such as when the user's own Gitea is down.
 */
export const installButtonLabel = (
  setup: ComputerSetup,
  { agents }: ChoicesOnThePage,
): string | undefined => {
  const states = [...setup.parts, ...setup.agents].map(({ state }) => state._tag)
  if (states.includes("Failed")) return "Try again"
  const aChosenAgentIsMissing = setup.agents.some(
    ({ name, state }) => state._tag === "Missing" && agents.includes(name),
  )
  if (aChosenAgentIsMissing || !everythingIsInstalled(setup)) return "Install"
  if (canBeStarted(stateOfPart(setup, "forge"))) return "Start the forge"
  return undefined
}
