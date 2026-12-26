import type { ComputerSetup } from "@agent-os/domain"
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

/** The one problem that the user reads first, for a computer that is not ready. */
export const setupProblemInWords = (
  setup: ComputerSetup,
  dockerName = dockerNameOn(systemOfThisComputer()),
): string | undefined => {
  if (setupIsInProgress(setup)) return "Setting up this computer"
  if (computerIsReady(setup)) return undefined
  const isStopped = (name: string) =>
    setup.parts.some((part) => part.name === name && part.state._tag === "Stopped")
  if (isStopped("docker")) return `${dockerName} is not running`
  if (isStopped("forge")) return "The forge does not answer"
  const signedOutAgent = setup.agents.find(({ state }) => state._tag === "SignedOut")
  const noAgentIsReady = setup.agents.every(({ state }) => state._tag !== "Ready")
  if (signedOutAgent !== undefined && noAgentIsReady) {
    return `${agentDisplayName(signedOutAgent.name)} is not signed in`
  }
  return "Setup is not finished"
}
