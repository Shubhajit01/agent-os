import type { ComputerSetup, SetupPart, SetupPartState } from "@agent-os/domain"
import { agentDisplayName, computerIsReady, setupIsInProgress } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createContext, createSignal, onSettled, useContext } from "solid-js"
import { dockerNameOn, systemOfThisComputer } from "./computer-system.ts"
import type { DaemonClient } from "./daemon-client.ts"

export interface ComputerSetupWatch {
  /** What this computer needs, live. `undefined` until the daemon looked at it the first time. */
  readonly setupNow: Accessor<ComputerSetup | undefined>
  /** The setup now; it waits only for the first look. */
  readonly waitForSetup: () => Promise<ComputerSetup>
}

/** The setup of this computer, for every screen under the app layout. */
export const ComputerSetupContext = createContext<ComputerSetupWatch>()

/** The setup of this computer. Only under the app layout, which provides it. */
export const useComputerSetup = (): ComputerSetupWatch => useContext(ComputerSetupContext)

/** Watches `computerSetup.watch` while the caller's owner lives. */
export function createComputerSetupWatch(daemon: DaemonClient): ComputerSetupWatch {
  const [setupNow, setSetupNow] = createSignal<ComputerSetup | undefined>(undefined)
  const firstSetup = Promise.withResolvers<ComputerSetup>()
  const showSetup = (setup: ComputerSetup) => {
    setSetupNow(setup)
    firstSetup.resolve(setup)
  }
  const waitForSetup = async () => {
    const first = await firstSetup.promise
    return setupNow() ?? first
  }
  onSettled(() => {
    const watching = Effect.runFork(
      daemon["computerSetup.watch"]().pipe(
        Stream.runForEach((setup) => Effect.sync(() => showSetup(setup))),
      ),
    )
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
    }
  })
  return { setupNow, waitForSetup }
}

const stateOfPart = (setup: ComputerSetup, wanted: SetupPart["name"]) =>
  setup.parts.find(({ name }) => name === wanted)?.state

const isStarting = (state: SetupPartState | undefined) =>
  state?._tag === "InProgress" &&
  (state.work._tag === "Starting" ||
    (state.work._tag === "WaitingForUser" && state.work.action === "AcceptTheDockerTerms"))

const workInWords = (setup: ComputerSetup, dockerName: string): string => {
  if (isStarting(stateOfPart(setup, "docker"))) return `Starting ${dockerName}`
  if (isStarting(stateOfPart(setup, "forge"))) return "Starting the forge"
  return "Setting up this computer"
}

/** True while Agent OS solves the problem and the user has nothing to do. */
export const agentOsSolvesTheProblem = (setup: ComputerSetup): boolean =>
  setupIsInProgress(setup) &&
  ![...setup.parts, ...setup.agents].some(
    ({ state }) => state._tag === "InProgress" && state.work._tag === "WaitingForUser",
  )

/** The one problem that the user reads first, for a computer that is not ready. */
export const setupProblemInWords = (
  setup: ComputerSetup,
  dockerName = dockerNameOn(systemOfThisComputer()),
): string | undefined => {
  if (setupIsInProgress(setup)) return workInWords(setup, dockerName)
  if (computerIsReady(setup)) return undefined
  const docker = stateOfPart(setup, "docker")
  const forge = stateOfPart(setup, "forge")
  if (docker?._tag === "Stopped") return `${dockerName} is not running`
  if (docker?._tag === "Failed") return `${dockerName} is not ready`
  if (forge?._tag === "Stopped") return "The forge does not answer"
  if (forge?._tag === "Failed") return "The forge is not ready"
  const signedOutAgent = setup.agents.find(({ state }) => state._tag === "SignedOut")
  const noAgentIsReady = setup.agents.every(({ state }) => state._tag !== "Ready")
  if (signedOutAgent !== undefined && noAgentIsReady) {
    return `${agentDisplayName(signedOutAgent.name)} is not signed in`
  }
  return "Setup is not finished"
}
