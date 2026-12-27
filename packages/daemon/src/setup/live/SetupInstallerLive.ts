import {
  AGENT_PRESETS,
  type Agent,
  type AgentLaunch,
  AgentName,
  type ComputerSetup,
  type ForgeStatus,
  launchName,
  type SetupPart,
  type SetupPartState,
  type SetupWork,
  stateOfPart,
} from "@agent-os/domain"
import { type TaggedFailure, toApiError } from "@agent-os/protocol"
import {
  Cache,
  Clock,
  Duration,
  Effect,
  Equal,
  Exit,
  Fiber,
  FiberMap,
  Layer,
  Option,
  Ref,
  Result,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { AgentAdapters, AgentRuntime, AgentSignInFailed, Agents } from "../../agent/index.ts"
import { ForgeConnector, type ForgeTarget, ForgeUnreachable } from "../../forge/index.ts"
import { DockerDesktop } from "../DockerDesktop.ts"
import { GitInstaller } from "../GitInstaller.ts"
import { SetupInstaller } from "../SetupInstaller.ts"

export interface SetupInstallerOptions {
  /** How often a watching tab makes us look at the computer again. Default: 10 seconds. */
  readonly timeBetweenLooks?: Duration.Input
  /** How long the user has to sign in to an agent in the browser. Default: 10 minutes. */
  readonly timeToSignIn?: Duration.Input
  /** How long a failed start of the forge rests before the automatic start tries. Default: 1 minute. */
  readonly restAfterFailedStart?: Duration.Input
}

/** If a stopped forge may start without a press of the user. */
type AutomaticStart =
  | { readonly _tag: "Allowed" }
  | { readonly _tag: "RestingAfterFailure"; readonly untilMillis: number }
  | { readonly _tag: "StoppedByUser" }

const ALLOWED: AutomaticStart = { _tag: "Allowed" }

/** One line of the setup: a part, or an agent by its name. */
type SetupLine = SetupPart["name"] | `agent ${string}`

/** `InProgress` or `Failed`: what the install knows and the computer does not show. */
type InstallState = Extract<SetupPartState, { _tag: "InProgress" | "Failed" }>

interface SetupKnowledge {
  readonly foundOnComputer: ComputerSetup
  readonly installs: ReadonlyMap<SetupLine, InstallState>
}

const READY: SetupPartState = { _tag: "Ready" }

const SIGN_IN_IN_THE_BROWSER: SetupWork = { _tag: "WaitingForUser", action: "SignInInTheBrowser" }

/**
 * A question to an agent starts its program, so a login that was there is asked again only after
 * this time. An agent with no login is asked at each look: the user can sign in in a terminal.
 */
const TIME_TO_TRUST_A_LOGIN = Duration.minutes(5)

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

type PartsOnComputer = ComputerSetup["parts"]

const agentOsCanStart = (state: SetupPartState | undefined) =>
  state?._tag === "Stopped" && state.canStart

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
      const agentRuntime = yield* AgentRuntime
      const signInStates = yield* Cache.makeWith(
        (launch: AgentLaunch) => agentRuntime.signInState(launch),
        {
          capacity: 100,
          timeToLive: (answer) =>
            Exit.isSuccess(answer) && answer.value !== "SignedOut"
              ? TIME_TO_TRUST_A_LOGIN
              : Duration.zero,
        },
      )
      const automaticStart = yield* Ref.make<AutomaticStart>(ALLOWED)
      const runningInstalls = yield* FiberMap.make<string>()
      const oneSignInStartAtATime = yield* Semaphore.make(1)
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

      const addedAgents = listAgents.pipe(
        Effect.catch((error) =>
          Effect.as(
            Effect.logWarning(`setup could not read the agents: ${reasonOf(error)}`),
            Array.of<Agent>(),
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

      const stateOfAddedAgent = ({ name, launch }: Agent): Effect.Effect<SetupPartState> =>
        Cache.get(signInStates, launch).pipe(
          Effect.map((signIn) =>
            signIn === "SignedOut"
              ? { _tag: "SignedOut" as const, canSignIn: AGENT_PRESETS[name] !== undefined }
              : READY,
          ),
          Effect.catch((error) =>
            Effect.succeed({ _tag: "Failed" as const, reason: reasonOf(error) }),
          ),
        )

      const findAgentsOnComputer = Effect.gen(function* () {
        const added = yield* addedAgents
        const missing = Object.keys(AGENT_PRESETS)
          .map((name) => AgentName.make(name))
          .filter((name) => !added.some((agent) => agent.name === name))
          .map((name) => ({ name, state: { _tag: "Missing", canInstall: true } as const }))
        const found = yield* Effect.forEach(
          added,
          (agent) => Effect.map(stateOfAddedAgent(agent), (state) => ({ name: agent.name, state })),
          { concurrency: "unbounded" },
        )
        const presetsFirst = Object.keys(AGENT_PRESETS)
        const placeOf = (name: string) =>
          presetsFirst.includes(name) ? presetsFirst.indexOf(name) : presetsFirst.length
        return [...found, ...missing].sort((a, b) => placeOf(a.name) - placeOf(b.name))
      })

      const lookAtTheComputerWith = (findParts: Effect.Effect<PartsOnComputer>) =>
        Effect.all(
          { parts: findParts, agents: findAgentsOnComputer },
          { concurrency: "unbounded" },
        ).pipe(
          Effect.flatMap((foundOnComputer) =>
            SubscriptionRef.update(knowledge, (now) =>
              forgetFailuresOfReadyLines({ ...now, foundOnComputer }),
            ),
          ),
          Semaphore.withPermits(oneLookAtATime, 1),
        )

      const lookAtTheComputer = lookAtTheComputerWith(findPartsOnComputer)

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
       * Runs the work of one line and keeps its state: `Failed` with the reason after a failure,
       * nothing after a stop or a defect, and what the computer shows after a success.
       */
      const runWorkOfLine = <E extends TaggedFailure>(
        line: SetupLine,
        install: (showWork: (work: SetupWork) => Effect.Effect<void>) => Effect.Effect<void, E>,
      ): Effect.Effect<Result.Result<void, E>> =>
        Effect.logInfo(`Setup of ${line} started`).pipe(
          Effect.andThen(install(showWorkOf(line))),
          Effect.andThen(Effect.logInfo(`Setup of ${line} is done`)),
          Effect.andThen(lookAtTheComputer),
          Effect.andThen(forgetInstallState(line)),
          Effect.as(Result.succeed(undefined)),
          Effect.catch((error) =>
            Effect.logWarning(`Setup of ${line} failed`, error).pipe(
              Effect.andThen(setInstallState(line, { _tag: "Failed", reason: reasonOf(error) })),
              Effect.as(Result.fail(error)),
            ),
          ),
          Effect.onError(() => forgetInstallState(line)),
        )

      /** True after a success. */
      const installLine = <E extends TaggedFailure>(
        line: SetupLine,
        install: (showWork: (work: SetupWork) => Effect.Effect<void>) => Effect.Effect<void, E>,
      ) => Effect.map(runWorkOfLine(line, install), Result.isSuccess)

      const connectForge = (target: ForgeTarget) =>
        installLine("forge", (showWork) =>
          Effect.gen(function* () {
            yield* showWork({ _tag: "Starting" })
            yield* forge.connect({ provider: "gitea", target })
          }),
        )

      const rememberResultOfForgeStart = (forgeStarted: boolean) =>
        Effect.gen(function* () {
          const rest = Duration.toMillis(options.restAfterFailedStart ?? "1 minute")
          const untilMillis = (yield* Clock.currentTimeMillis) + rest
          yield* Ref.set(
            automaticStart,
            forgeStarted ? ALLOWED : { _tag: "RestingAfterFailure", untilMillis },
          )
        })

      const makeDockerReadyThenStartForge = (
        makeDockerReady: DockerDesktop["Service"]["installAndStart"],
        startForge: Effect.Effect<boolean>,
      ) =>
        Effect.gen(function* () {
          yield* showWorkOf("forge")({ _tag: "WaitingForDocker" })
          const dockerRuns = yield* installLine("docker", makeDockerReady)
          if (!dockerRuns) yield* forgetInstallState("forge")
          yield* rememberResultOfForgeStart(dockerRuns && (yield* startForge))
        }).pipe(Effect.onError(() => forgetInstallState("forge")))

      const installDockerThenManagedForge = makeDockerReadyThenStartForge(
        docker.installAndStart,
        connectForge({ _tag: "Managed" }),
      )

      const startForgeAgain = installLine("forge", (showWork) =>
        Effect.gen(function* () {
          yield* showWork({ _tag: "Starting" })
          const status = yield* forge.startConnectedForge
          if (Option.isNone(status) || status.value.health.reachable) return
          const { connection, health } = status.value
          return yield* new ForgeUnreachable({
            url: connection.url,
            reason: health.problem ?? "The forge does not answer.",
          })
        }),
      )

      const startForgeAgainAsDockerRuns = Effect.flatMap(
        startForgeAgain,
        rememberResultOfForgeStart,
      )

      const startDockerThenForgeAgain = makeDockerReadyThenStartForge(
        (showWork) =>
          Effect.andThen(showWork({ _tag: "Starting" }), docker.startInstalled(showWork)),
        startForgeAgain,
      )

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

      const signInToAgent = (
        { name, launch }: Agent,
        showWork: (work: SetupWork) => Effect.Effect<void>,
      ) =>
        Effect.gen(function* () {
          yield* showWork(SIGN_IN_IN_THE_BROWSER)
          const command = launchName(launch)
          const signIn = AGENT_PRESETS[name]?.signIn
          if (signIn === undefined) {
            return yield* new AgentSignInFailed({
              command,
              reason: "Sign in with the agent's own program.",
            })
          }
          yield* agentRuntime.signIn({ launch, acpMethodId: signIn.acpMethodId }).pipe(
            Effect.timeoutOrElse({
              duration: options.timeToSignIn ?? "10 minutes",
              orElse: () =>
                Effect.fail(
                  new AgentSignInFailed({ command, reason: "The sign-in did not finish." }),
                ),
            }),
          )
          yield* Cache.invalidate(signInStates, launch)
        })

      /** The adapter of an agent with its own launch is the user's: Agent OS does not install it. */
      const usesTheAdapterOfThePreset = (name: AgentName, added: Agent | undefined) =>
        added === undefined || Equal.equals(added.launch, AGENT_PRESETS[name]?.launch)

      const installAdapterAndAddAgent = (
        name: AgentName,
        showWork: (work: SetupWork) => Effect.Effect<void>,
      ) =>
        Effect.gen(function* () {
          const added = (yield* listAgents).find((agent) => agent.name === name)
          if (usesTheAdapterOfThePreset(name, added) && (yield* adapters.needsInstall(name))) {
            yield* showWork({ _tag: "Installing" })
            yield* adapters.install(name)
          }
          yield* showWork({ _tag: "Checking" })
          return added ?? (yield* addAgent({ name, launch: undefined }))
        })

      const installAgent = (name: AgentName) =>
        installLine(lineOfAgent(name), (showWork) =>
          Effect.gen(function* () {
            const agent = yield* installAdapterAndAddAgent(name, showWork)
            yield* Cache.invalidate(signInStates, agent.launch)
            if ((yield* Cache.get(signInStates, agent.launch)) !== "SignedOut") return
            yield* signInToAgent(agent, showWork)
          }),
        )

      const signInFailed = (name: AgentName, reason: string) =>
        new AgentSignInFailed({ command: name, reason })

      /** The old sign-in must end first: its end forgets the state of the line. */
      const startSignInAgain = (name: AgentName) =>
        Effect.gen(function* () {
          const line = lineOfAgent(name)
          yield* FiberMap.remove(runningInstalls, line)
          return yield* FiberMap.run(
            runningInstalls,
            line,
            runWorkOfLine(line, (showWork) =>
              Effect.flatMap(installAdapterAndAddAgent(name, showWork), (agent) =>
                signInToAgent(agent, showWork),
              ),
            ),
          )
        }).pipe(Semaphore.withPermits(oneSignInStartAtATime, 1))

      const signIn = (name: AgentName) =>
        Effect.gen(function* () {
          const ended = yield* Fiber.await(yield* startSignInAgain(name))
          if (Exit.isFailure(ended)) return yield* signInFailed(name, "The sign-in was stopped.")
          if (Result.isFailure(ended.value)) {
            return yield* signInFailed(name, reasonOf(ended.value.failure))
          }
        })

      /** `onlyIfMissing`: an install that runs already goes on. */
      const installInBackground = (line: SetupLine, install: Effect.Effect<unknown>) =>
        FiberMap.run(runningInstalls, line, install, { onlyIfMissing: true })

      const automaticStartIsAllowed = Effect.gen(function* () {
        const start = yield* Ref.get(automaticStart)
        switch (start._tag) {
          case "Allowed":
            return true
          case "RestingAfterFailure":
            return (yield* Clock.currentTimeMillis) >= start.untilMillis
          case "StoppedByUser":
            return false
        }
      })

      const startForgeIfItStopped = (parts: PartsOnComputer) =>
        Effect.gen(function* () {
          const forgeState = stateOfPart({ parts }, "forge")
          const dockerState = stateOfPart({ parts }, "docker")
          if (forgeState?._tag === "Ready") return yield* Ref.set(automaticStart, ALLOWED)
          if (!agentOsCanStart(forgeState) || !(yield* automaticStartIsAllowed)) return
          if (dockerState?._tag === "Ready") {
            yield* installInBackground("forge", startForgeAgainAsDockerRuns)
          } else if (agentOsCanStart(dockerState)) {
            yield* installInBackground("forge", startDockerThenForgeAgain)
          }
        })

      const lookAndStartStoppedForge = lookAtTheComputerWith(
        Effect.tap(findPartsOnComputer, startForgeIfItStopped),
      )

      const lookAgainWhileWatched = Stream.tick(options.timeBetweenLooks ?? "10 seconds").pipe(
        Stream.drop(1),
        Stream.mapEffect(() => lookAndStartStoppedForge),
        Stream.drain,
      )

      const changesOfTheSetup = SubscriptionRef.changes(knowledge).pipe(
        Stream.map(setupToShow),
        Stream.changes,
      )

      return SetupInstaller.of({
        watch: Stream.unwrap(
          Effect.as(
            lookAndStartStoppedForge,
            Stream.merge(changesOfTheSetup, lookAgainWhileWatched),
          ),
        ),
        install: ({ forge: chosenForge, agents }) =>
          Effect.gen(function* () {
            yield* installInBackground("git", installLine("git", git.install))
            yield* installInBackground("forge", installForge(chosenForge))
            yield* Effect.forEach(agents, (name) =>
              installInBackground(lineOfAgent(name), installAgent(name)),
            )
          }),
        signIn,
        stopInstall: Effect.andThen(
          Ref.set(automaticStart, { _tag: "StoppedByUser" }),
          FiberMap.clear(runningInstalls),
        ),
      })
    }),
  )

/**
 * Needs `GitInstaller`, `DockerDesktop`, `ForgeConnector`, `AgentAdapters`, `AgentRuntime` and
 * `Agents`.
 */
export const SetupInstallerLive = makeSetupInstaller()
