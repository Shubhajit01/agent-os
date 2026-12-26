import {
  AGENT_PRESETS,
  AgentName,
  type ComputerSetup,
  type ForgeStatus,
  type SetupPart,
  type SetupPartState,
  type SetupWork,
} from "@agent-os/domain"
import { type TaggedFailure, toApiError } from "@agent-os/protocol"
import { type Duration, Effect, FiberMap, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { AgentAdapters, Agents } from "../../agent/index.ts"
import { ForgeConnector, type ForgeTarget } from "../../forge/index.ts"
import { DockerDesktop } from "../DockerDesktop.ts"
import { GitInstaller } from "../GitInstaller.ts"
import { SetupInstaller } from "../SetupInstaller.ts"

export interface SetupInstallerOptions {
  /** How often a watching tab makes us look at the computer again. Default: 10 seconds. */
  readonly timeBetweenLooks?: Duration.Input
}

/** One line of the setup: a part, or an agent by its name. */
type SetupLine = SetupPart["name"] | `agent ${string}`

/** `InProgress` or `Failed`: what the install knows and the computer does not show. */
type InstallState = Extract<SetupPartState, { _tag: "InProgress" | "Failed" }>

interface SetupKnowledge {
  readonly foundOnComputer: ComputerSetup
  readonly installs: ReadonlyMap<SetupLine, InstallState>
}

const READY: SetupPartState = { _tag: "Ready" }

const lineOfAgent = (agent: string): SetupLine => `agent ${agent}`

const setupToShow = ({ foundOnComputer, installs }: SetupKnowledge): ComputerSetup => ({
  parts: foundOnComputer.parts.map(({ name, state }) => ({
    name,
    state: installs.get(name) ?? state,
  })),
  agents: foundOnComputer.agents.map(({ name, state }) => ({
    name,
    state: installs.get(lineOfAgent(name)) ?? state,
  })),
})

/** Without this, an old failure comes back when a part that was ready stops. */
const forgetFailuresOfReadyLines = ({
  foundOnComputer,
  installs,
}: SetupKnowledge): SetupKnowledge => {
  const readyLines = new Set<SetupLine>([
    ...foundOnComputer.parts.filter(({ state }) => state._tag === "Ready").map(({ name }) => name),
    ...foundOnComputer.agents
      .filter(({ state }) => state._tag === "Ready")
      .map(({ name }) => lineOfAgent(name)),
  ])
  const stillTrue = [...installs].filter(
    ([line, install]) => install._tag !== "Failed" || !readyLines.has(line),
  )
  return { foundOnComputer, installs: new Map(stillTrue) }
}

const stateOfConnectedForge = ({ connection, health }: ForgeStatus): SetupPartState => {
  if (health.authenticated) return READY
  if (!health.reachable) return { _tag: "Stopped", canStart: connection.mode === "managed" }
  return { _tag: "Failed", reason: health.problem ?? "The forge refused the token." }
}

const reasonOf = (error: TaggedFailure) => toApiError(error, "values").message

/** `SetupInstaller` over the ports of this feature, the forge and the agents. */
export const makeSetupInstaller = (options: SetupInstallerOptions = {}) =>
  Layer.effect(
    SetupInstaller,
    Effect.gen(function* () {
      const git = yield* GitInstaller
      const docker = yield* DockerDesktop
      const forge = yield* ForgeConnector
      const adapters = yield* AgentAdapters
      const { add: addAgent, list: listAgents } = yield* Agents
      const runningInstalls = yield* FiberMap.make<string>()
      const oneLookAtATime = yield* Semaphore.make(1)
      const knowledge = yield* SubscriptionRef.make<SetupKnowledge>({
        foundOnComputer: { parts: [], agents: [] },
        installs: new Map(),
      })

      const connectedForge = forge.status.pipe(
        Effect.map((status) => ({
          state: stateOfConnectedForge(status),
          mode: status.connection.mode,
        })),
        Effect.catchTag("ForgeNotConnected", () =>
          Effect.succeed({
            state: { _tag: "Missing", canInstall: true } as const,
            mode: undefined,
          }),
        ),
        Effect.catch((error) =>
          Effect.succeed({
            state: { _tag: "Failed", reason: reasonOf(error) } as const,
            mode: undefined,
          }),
        ),
      )

      const namesOfAddedAgents = listAgents.pipe(
        Effect.map((agents) => agents.map((agent) => agent.name)),
        Effect.catch((error) =>
          Effect.as(
            Effect.logWarning(`setup could not read the agents: ${reasonOf(error)}`),
            Array.of<AgentName>(),
          ),
        ),
      )

      const findPartsOnComputer = Effect.gen(function* () {
        const [gitState, dockerState, forgeNow] = yield* Effect.all(
          [git.state, docker.state, connectedForge],
          { concurrency: "unbounded" },
        )
        const parts: ReadonlyArray<SetupPart> = [
          { name: "git", state: gitState },
          { name: "docker", state: dockerState },
          { name: "forge", state: forgeNow.state },
        ]
        return forgeNow.mode === "external" ? parts.filter(({ name }) => name !== "docker") : parts
      })

      const findAgentsOnComputer = Effect.map(namesOfAddedAgents, (added) => {
        const presets = Object.keys(AGENT_PRESETS).map((name) => AgentName.make(name))
        const names = [...presets, ...added.filter((name) => !presets.includes(name))]
        return names.map((name) => ({
          name,
          state: added.includes(name) ? READY : ({ _tag: "Missing", canInstall: true } as const),
        }))
      })

      const lookAtTheComputer = Effect.all(
        { parts: findPartsOnComputer, agents: findAgentsOnComputer },
        { concurrency: "unbounded" },
      ).pipe(
        Effect.flatMap((foundOnComputer) =>
          SubscriptionRef.update(knowledge, (now) =>
            forgetFailuresOfReadyLines({ ...now, foundOnComputer }),
          ),
        ),
        Semaphore.withPermits(oneLookAtATime, 1),
      )

      const setInstallState = (line: SetupLine, install: InstallState) =>
        SubscriptionRef.update(knowledge, (now) => ({
          ...now,
          installs: new Map(now.installs).set(line, install),
        }))

      const forgetInstallState = (line: SetupLine) =>
        SubscriptionRef.update(knowledge, (now) => {
          const installs = new Map(now.installs)
          installs.delete(line)
          return { ...now, installs }
        })

      const showWorkOf = (line: SetupLine) => (work: SetupWork) =>
        setInstallState(line, { _tag: "InProgress", work })

      /**
       * Runs the install of one line and keeps its state: `Failed` with the reason after a failure,
       * nothing after a stop or a defect, and what the computer shows after a success. True after a success.
       */
      const installLine = <E extends TaggedFailure>(
        line: SetupLine,
        install: (showWork: (work: SetupWork) => Effect.Effect<void>) => Effect.Effect<void, E>,
      ): Effect.Effect<boolean> =>
        Effect.logInfo(`Setup of ${line} started`).pipe(
          Effect.andThen(install(showWorkOf(line))),
          Effect.andThen(Effect.logInfo(`Setup of ${line} is done`)),
          Effect.andThen(lookAtTheComputer),
          Effect.andThen(forgetInstallState(line)),
          Effect.as(true),
          Effect.catch((error) =>
            Effect.logWarning(`Setup of ${line} failed`, error).pipe(
              Effect.andThen(setInstallState(line, { _tag: "Failed", reason: reasonOf(error) })),
              Effect.as(false),
            ),
          ),
          Effect.onError(() => forgetInstallState(line)),
        )

      const connectForge = (target: ForgeTarget) =>
        installLine("forge", (showWork) =>
          Effect.gen(function* () {
            yield* showWork({ _tag: "Starting" })
            yield* forge.connect({ provider: "gitea", target })
          }),
        )

      const installDockerThenManagedForge = Effect.gen(function* () {
        yield* showWorkOf("forge")({ _tag: "WaitingForDocker" })
        const dockerRuns = yield* installLine("docker", docker.installAndStart)
        if (dockerRuns) yield* connectForge({ _tag: "Managed" })
        else yield* forgetInstallState("forge")
      }).pipe(Effect.onError(() => forgetInstallState("forge")))

      const installForge = (chosen: ForgeTarget | undefined) =>
        Effect.gen(function* () {
          if (chosen?._tag === "External") return yield* connectForge(chosen)
          const { state, mode } = yield* connectedForge
          const nothingToDo = state._tag === "Ready" || (chosen === undefined && mode !== "managed")
          if (nothingToDo) return
          // The connector refuses this change of forge. Docker must not be installed before it does.
          if (mode === "external") return yield* connectForge({ _tag: "Managed" })
          yield* installDockerThenManagedForge
        })

      const installAgent = (name: AgentName) =>
        installLine(lineOfAgent(name), (showWork) =>
          Effect.gen(function* () {
            if ((yield* listAgents).some((agent) => agent.name === name)) return
            if (yield* adapters.needsInstall(name)) {
              yield* showWork({ _tag: "Installing" })
              yield* adapters.install(name)
            }
            yield* showWork({ _tag: "Checking" })
            yield* addAgent({ name, launch: undefined })
          }),
        )

      /** `onlyIfMissing`: an install that runs already goes on. */
      const installInBackground = (line: SetupLine, install: Effect.Effect<unknown>) =>
        FiberMap.run(runningInstalls, line, install, { onlyIfMissing: true })

      const lookAgainWhileWatched = Stream.tick(options.timeBetweenLooks ?? "10 seconds").pipe(
        Stream.drop(1),
        Stream.mapEffect(() => lookAtTheComputer),
        Stream.drain,
      )

      const changesOfTheSetup = SubscriptionRef.changes(knowledge).pipe(
        Stream.map(setupToShow),
        Stream.changes,
      )

      return SetupInstaller.of({
        watch: Stream.unwrap(
          Effect.as(lookAtTheComputer, Stream.merge(changesOfTheSetup, lookAgainWhileWatched)),
        ),
        install: ({ forge: chosenForge, agents }) =>
          Effect.gen(function* () {
            yield* installInBackground("git", installLine("git", git.install))
            yield* installInBackground("forge", installForge(chosenForge))
            yield* Effect.forEach(agents, (name) =>
              installInBackground(lineOfAgent(name), installAgent(name)),
            )
          }),
        stopInstall: FiberMap.clear(runningInstalls),
      })
    }),
  )

/** Needs `GitInstaller`, `DockerDesktop`, `ForgeConnector`, `AgentAdapters` and `Agents`. */
export const SetupInstallerLive = makeSetupInstaller()
