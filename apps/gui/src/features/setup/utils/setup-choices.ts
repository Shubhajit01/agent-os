import {
  type AgentName,
  type ComputerSetup,
  computerIsReady,
  type SetupPart,
  type SetupPartState,
  setupIsInProgress,
} from "@agent-os/domain"
import type { ForgeTarget, SetupChoices } from "@agent-os/protocol"

/** What the Setup page is for now. */
export type SetupPhase = "Choosing" | "Installing" | "Finished"

export const phaseOfSetup = (setup: ComputerSetup): SetupPhase => {
  if (setupIsInProgress(setup)) return "Installing"
  return computerIsReady(setup) ? "Finished" : "Choosing"
}

export const stateOfPart = (
  setup: ComputerSetup,
  name: SetupPart["name"],
): SetupPartState | undefined => setup.parts.find((part) => part.name === name)?.state

/** What the page asks about the forge. */
export type ForgeQuestion =
  | "WhichForge"
  /** Their own Gitea is connected, but it refuses the token. The same address takes a new one. */
  | "NewToken"
  | "Nothing"

export const forgeQuestionOf = (setup: ComputerSetup): ForgeQuestion => {
  const forge = stateOfPart(setup, "forge")?._tag
  if (forge !== "Missing" && forge !== "Failed") return "Nothing"
  const theirOwnForgeIsConnected = stateOfPart(setup, "docker") === undefined
  return theirOwnForgeIsConnected ? "NewToken" : "WhichForge"
}

/** What the user chose on the page. `forge` is `undefined` while the address or token is missing. */
export interface ChoicesOnThePage {
  readonly forge: ForgeTarget | undefined
  readonly agents: ReadonlyArray<AgentName>
}

/** With their own Gitea, nothing needs Docker. The managed forge starts only after Docker is ready. */
export const dockerIsNeeded = (setup: ComputerSetup, forge: ForgeTarget | undefined) => {
  const forgeNow = stateOfPart(setup, "forge")
  if (forgeNow?._tag === "InProgress") {
    const dockerIsReady = stateOfPart(setup, "docker")?._tag === "Ready"
    return forgeNow.work._tag === "WaitingForDocker" || dockerIsReady
  }
  return forgeQuestionOf(setup) !== "WhichForge" || forge?._tag === "Managed"
}

/** The parts that this computer needs with the chosen forge. */
export const neededPartsOf = (setup: ComputerSetup, forge: ForgeTarget | undefined) =>
  setup.parts.filter(({ name }) => name !== "docker" || dockerIsNeeded(setup, forge))

export const onlyTheUserCanDoIt = (state: SetupPartState) =>
  (state._tag === "Missing" && !state.canInstall) || (state._tag === "Stopped" && !state.canStart)

/** What "Install" asks the daemon for, or `undefined` while something is missing for it. */
export const choicesToInstall = (
  setup: ComputerSetup,
  { forge, agents }: ChoicesOnThePage,
): SetupChoices | undefined => {
  const neededParts = neededPartsOf(setup, forge)
  const hasAnAgent = agents.length > 0 || setup.agents.some(({ state }) => state._tag === "Ready")
  if (!hasAnAgent || neededParts.some(({ state }) => onlyTheUserCanDoIt(state))) return undefined
  if (forgeQuestionOf(setup) === "Nothing") return { agents }
  return forge === undefined ? undefined : { forge, agents }
}

/** Every needed part and an agent are there, though something may be stopped. */
export const everythingIsInstalled = (setup: ComputerSetup, forge: ForgeTarget | undefined) =>
  neededPartsOf(setup, forge).every(({ state }) => state._tag !== "Missing") &&
  setup.agents.some(({ state }) => state._tag === "Ready")

const canBeStarted = (state: SetupPartState | undefined) =>
  state?._tag === "Stopped" && state.canStart

/**
 * The main button says what it does: install, start what is stopped, or try a failed part again.
 * `undefined`: nothing is left that Agent OS can do, such as when the user's own Gitea is down.
 */
export const installButtonLabel = (
  setup: ComputerSetup,
  forge: ForgeTarget | undefined,
  dockerName: string,
): string | undefined => {
  const states = [...neededPartsOf(setup, forge), ...setup.agents].map(({ state }) => state._tag)
  if (states.includes("Failed")) return "Try again"
  if (!everythingIsInstalled(setup, forge)) return "Install"
  if (canBeStarted(stateOfPart(setup, "docker"))) return `Start ${dockerName}`
  return canBeStarted(stateOfPart(setup, "forge")) ? "Start the forge" : undefined
}
