import { describe, expect, test } from "bun:test"
import {
  AGENT_PRESETS,
  type Agent,
  type AgentLaunch,
  AgentName,
  type ComputerSetup,
  computerIsReady,
  type ForgeStatus,
} from "@agent-os/domain"
import {
  DateTime,
  Deferred,
  type Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Redacted,
  Stream,
} from "effect"
import {
  AgentAdapters,
  AgentRuntime,
  AgentSignInFailed,
  AgentStartError,
  Agents,
} from "../../agent/index.ts"
import { ForgeAlreadyConnected, ForgeConnector, ForgeNotConnected } from "../../forge/index.ts"
import { GitInstaller } from "../GitInstaller.ts"
import { SetupInstaller } from "../SetupInstaller.ts"
import { makeSetupInstaller, type SetupInstallerOptions } from "./SetupInstallerLive.ts"

const claude = AgentName.make("claude")
const codex = AgentName.make("codex")
const now = DateTime.makeUnsafe("2026-12-26T10:00:00Z")

/** A computer that the fake ports read and change. */
interface FakeComputer {
  /** How many times the connected forge was started with no press of the user. */
  forgeStarts: number
  forgeCannotStart?: boolean
  forgeProblem?: string
  /** The start of the forge waits here when it is given. */
  forgeCanStart?: Deferred.Deferred<void>
  forge?: "managed" | "external"
  forgeAnswers: boolean
  readonly agents: Array<AgentName>
  readonly installed: Array<string>
  /** Agents that the user must sign in to. */
  readonly signedOut: Set<string>
  readonly signIns: Array<string>
  signInProblem?: string
  /** The user is on the sign-in page until this is given. */
  userSignsIn?: Deferred.Deferred<void>
  /** The adapters are gone: an added agent does not start until its adapter is installed. */
  adaptersAreGone?: boolean
}

const newComputer = (state: Partial<FakeComputer> = {}): FakeComputer => ({
  forgeStarts: 0,
  forgeAnswers: true,
  agents: [],
  installed: [],
  signedOut: new Set(),
  signIns: [],
  ...state,
})

const forgeStatusOf = (computer: FakeComputer): ForgeStatus => ({
  connection: {
    provider: "gitea",
    mode: computer.forge ?? "managed",
    url: "http://127.0.0.1:3330",
    user: "agent-os",
    connectedAt: now,
  },
  health: {
    reachable: computer.forgeAnswers,
    authenticated: computer.forgeAnswers,
    ...(computer.forgeProblem !== undefined ? { problem: computer.forgeProblem } : {}),
    checkedAt: now,
  },
})

const agentNamed = (name: AgentName) => ({ name, launch: AGENT_PRESETS[name]?.launch }) as Agent

const commandOf = (launch: AgentLaunch) => (launch._tag === "Acp" ? launch.command : launch._tag)

const portsOf = (computer: FakeComputer) =>
  Layer.mergeAll(
    Layer.succeed(GitInstaller, {
      state: Effect.succeed({ _tag: "Ready" } as const),
      install: () => Effect.void,
    }),
    Layer.succeed(ForgeConnector, {
      connect: ({ target }) =>
        Effect.gen(function* () {
          const wanted = target._tag === "Managed" ? "managed" : "external"
          if (computer.forge !== undefined && computer.forge !== wanted)
            return yield* new ForgeAlreadyConnected({
              url: forgeStatusOf(computer).connection.url,
            })
          computer.forge = wanted
          computer.installed.push(`${computer.forge} forge`)
          return forgeStatusOf(computer)
        }),
      status: Effect.suspend(() =>
        computer.forge === undefined
          ? Effect.fail(new ForgeNotConnected())
          : Effect.succeed(forgeStatusOf(computer)),
      ),
      startConnectedForge: Effect.gen(function* () {
        computer.forgeStarts += 1
        if (computer.forgeCanStart) yield* Deferred.await(computer.forgeCanStart)
        if (computer.forge === undefined) return Option.none()
        if (!computer.forgeCannotStart && computer.forgeProblem === undefined) {
          computer.forgeAnswers = true
        }
        return Option.some(forgeStatusOf(computer))
      }),
      disconnect: Effect.die("not used"),
    }),
    Layer.succeed(AgentAdapters, {
      commandSearchPath: "",
      needsInstall: (name) =>
        Effect.sync(() => computer.adaptersAreGone ?? !computer.agents.includes(name)),
      install: (name) =>
        Effect.sync(() => {
          computer.installed.push(`${name} adapter`)
          computer.adaptersAreGone = false
        }),
    }),
    Layer.succeed(AgentRuntime, {
      handshake: () => Effect.die("not used"),
      open: () => Effect.die("not used"),
      signInState: (launch) =>
        Effect.suspend(() => {
          const command = commandOf(launch)
          if (computer.adaptersAreGone)
            return Effect.fail(new AgentStartError({ command, reason: "not on the PATH" }))
          return Effect.succeed(computer.signedOut.has(command) ? "SignedOut" : "SignedIn")
        }),
      signIn: ({ launch, acpMethodId }) =>
        Effect.gen(function* () {
          const command = commandOf(launch)
          computer.signIns.push(acpMethodId)
          if (computer.userSignsIn)
            yield* Deferred.await(computer.userSignsIn).pipe(
              Effect.onInterrupt(() => Effect.sleep("5 millis")),
            )
          if (computer.signInProblem !== undefined)
            return yield* new AgentSignInFailed({ command, reason: computer.signInProblem })
          computer.signedOut.delete(command)
        }),
    }),
    Layer.succeed(Agents, {
      add: ({ name }) =>
        Effect.sync(() => {
          computer.agents.push(name)
          return agentNamed(name)
        }),
      list: Effect.sync(() => computer.agents.map(agentNamed)),
      get: () => Effect.die("not used"),
      default: Effect.die("not used"),
      remove: () => Effect.die("not used"),
      changeModelSettings: () => Effect.die("not used"),
      modelOffer: () => Effect.die("not used"),
      planLimits: () => Effect.die("not used"),
      savedFacts: () => Effect.die("unused"),
    }),
  )

const withInstaller = <A, E>(
  computer: FakeComputer,
  use: (installer: SetupInstaller["Service"]) => Effect.Effect<A, E>,
  options: SetupInstallerOptions = {},
) =>
  Effect.runPromise(
    Effect.flatMap(SetupInstaller, use).pipe(
      Effect.provide(
        makeSetupInstaller({ timeBetweenLooks: "10 millis", ...options }).pipe(
          Layer.provide(portsOf(computer)),
        ),
      ),
      Effect.timeout("2 seconds"),
    ),
  )

/** The first setup that `wanted` accepts, as a watching tab sees it. */
const watchUntil = (
  installer: SetupInstaller["Service"],
  wanted: (setup: ComputerSetup) => boolean,
) =>
  installer.watch.pipe(
    Stream.takeUntil(wanted),
    Stream.runCollect,
    Effect.map((seen) => seen[seen.length - 1] as ComputerSetup),
  )

const watchFor = (installer: SetupInstaller["Service"], time: Duration.Input) =>
  installer.watch.pipe(Stream.runDrain, Effect.timeoutOption(time))

const waitForSignIns = (computer: FakeComputer, count: number): Effect.Effect<void> =>
  Effect.suspend(() =>
    computer.signIns.length >= count
      ? Effect.void
      : Effect.andThen(Effect.sleep("1 millis"), waitForSignIns(computer, count)),
  )

const stateOf = (setup: ComputerSetup, name: string) =>
  [...setup.parts, ...setup.agents].find((line) => line.name === name)?.state

const isSettled = (setup: ComputerSetup) =>
  setup.parts.length > 0 &&
  [...setup.parts, ...setup.agents].every(({ state }) => state._tag !== "InProgress")

describe("SetupInstallerLive", () => {
  test("one install makes the computer ready: the managed forge and each agent", async () => {
    const computer = newComputer()
    const ready = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const before = yield* watchUntil(installer, isSettled)
        expect(computerIsReady(before)).toBe(false)
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [claude] })
        return yield* watchUntil(installer, computerIsReady)
      }),
    )
    expect(stateOf(ready, "codex")).toEqual({ _tag: "Missing", canInstall: true })
    expect(computer.installed.filter((what) => what !== "claude adapter")).toEqual([
      "managed forge",
    ])
    expect(computer.installed).toContain("claude adapter")
  })

  test("the user's own forge connects cleanly", async () => {
    const computer = newComputer()
    const ready = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({
          forge: { _tag: "External", url: "https://git.example.com", token: Redacted.make("t") },
          agents: [claude],
        })
        return yield* watchUntil(installer, computerIsReady)
      }),
    )
    expect(ready.parts.map(({ name }) => name)).toEqual(["git", "forge"])
    expect(computer.installed).toContain("external forge")
  })

  test("the user's own forge that is down stays, and managed forge does not overwrite it", async () => {
    const computer = newComputer({ forge: "external", forgeAnswers: false })
    const refused = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [] })
        return yield* watchUntil(installer, (setup) => stateOf(setup, "forge")?._tag === "Failed")
      }),
    )
    expect(stateOf(refused, "forge")?._tag).toBe("Failed")
    expect(computer.installed).toEqual([])
  })

  test("with no forge choice, a stopped managed forge starts again", async () => {
    const computer = newComputer({ forge: "managed", forgeAnswers: false, agents: [claude, codex] })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ agents: [] })
        yield* watchUntil(installer, computerIsReady)
      }),
    )
    expect(computer.installed).toEqual(["managed forge"])
  })

  test("while a tab watches, a stopped managed forge starts again", async () => {
    const computer = newComputer({
      forge: "managed",
      forgeAnswers: false,
      agents: [claude],
    })
    await withInstaller(computer, (installer) => watchUntil(installer, computerIsReady))
    expect(computer.forgeStarts).toBe(1)
  })

  test("a forge that does not answer after its start says so", async () => {
    const computer = newComputer({
      forge: "managed",
      forgeAnswers: false,
      forgeCannotStart: true,
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* watchUntil(installer, (setup) => stateOf(setup, "forge")?._tag === "Failed")
        yield* watchFor(installer, "50 millis")
      }),
    )
    expect(computer.forgeStarts).toBe(1)
  })

  test("a start that failed rests, then tries again on its own", async () => {
    const computer = newComputer({
      forgeProblem: "no answer",
      forge: "managed",
      forgeAnswers: false,
      agents: [claude],
    })
    await withInstaller(
      computer,
      (installer) =>
        Effect.gen(function* () {
          const failed = yield* watchUntil(
            installer,
            (setup) => stateOf(setup, "forge")?._tag === "Failed",
          )
          expect(stateOf(failed, "forge")).toEqual({ _tag: "Failed", reason: "no answer" })
          yield* watchFor(installer, "50 millis")
          expect(computer.forgeStarts).toBe(1)
          delete computer.forgeProblem
          yield* watchUntil(installer, computerIsReady)
        }),
      { restAfterFailedStart: "200 millis" },
    )
    expect(computer.forgeStarts).toBe(2)
  })

  test("after the user stops an automatic start, only an install starts the forge", async () => {
    const computer = newComputer({
      forgeCanStart: Deferred.makeUnsafe<void>(),
      forge: "managed",
      forgeAnswers: false,
      agents: [claude],
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* watchUntil(installer, (setup) => stateOf(setup, "forge")?._tag === "InProgress")
        yield* installer.stopInstall
        yield* watchFor(installer, "50 millis")
        expect(computer.forgeStarts).toBe(1)
        delete computer.forgeCanStart
        yield* installer.install({ agents: [] })
        yield* watchUntil(installer, computerIsReady)
      }),
    )
  })

  test("a forge that the user disconnects while it starts stays disconnected", async () => {
    const forgeCanStart = Deferred.makeUnsafe<void>()
    const computer = newComputer({
      forge: "managed",
      forgeAnswers: false,
      forgeCanStart,
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* watchUntil(installer, (setup) => stateOf(setup, "forge")?._tag === "InProgress")
        delete computer.forge
        yield* Deferred.succeed(forgeCanStart, undefined)
        const settled = yield* watchUntil(installer, isSettled)
        expect(stateOf(settled, "forge")).toEqual({ _tag: "Missing", canInstall: true })
      }),
    )
    expect(computer.installed).toEqual([])
  })

  test("nothing starts on its own when the forge is the user's own", async () => {
    const ownForge = newComputer({
      forge: "external",
      forgeAnswers: false,
    })
    await withInstaller(ownForge, (installer) => watchFor(installer, "50 millis"))
    expect(ownForge.forgeStarts).toBe(0)
    expect(ownForge.installed).toEqual([])
  })

  test("with no forge choice and no connected forge, adding an agent does not install forge", async () => {
    const computer = newComputer()
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ agents: [codex] })
        yield* watchUntil(installer, (setup) => stateOf(setup, "codex")?._tag === "Ready")
      }),
    )
    expect(computer.installed).toEqual(["codex adapter"])
  })

  test("an agent with no login is not ready; the install opens its sign-in and waits for the user", async () => {
    const computer = newComputer({
      forge: "managed",
      agents: [claude],
      signedOut: new Set(["claude-agent-acp"]),
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const before = yield* watchUntil(installer, isSettled)
        expect(stateOf(before, "claude")).toEqual({ _tag: "SignedOut", canSignIn: true })
        expect(computerIsReady(before)).toBe(false)
        yield* installer.install({ agents: [claude] })
        yield* watchUntil(installer, computerIsReady)
      }),
    )
    expect(computer.signIns).toEqual(["claude-ai-login"])
    expect(computer.installed).toEqual([])
  })

  test("a sign-in that fails says why; a login from a terminal then makes the agent ready", async () => {
    const computer = newComputer({
      agents: [codex],
      signedOut: new Set(["codex-acp"]),
      signInProblem: "the window was closed",
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ agents: [codex] })
        const failed = yield* watchUntil(
          installer,
          (setup) => stateOf(setup, "codex")?._tag === "Failed",
        )
        expect(stateOf(failed, "codex")).toEqual({
          _tag: "Failed",
          reason: "the window was closed",
        })
        computer.signedOut.clear()
        yield* watchUntil(installer, (setup) => stateOf(setup, "codex")?._tag === "Ready")
      }),
    )
  })

  test("signIn opens the page also when the agent says that it has a login, and gives the reason of a failure", async () => {
    const computer = newComputer({ agents: [claude] })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const before = yield* watchUntil(installer, isSettled)
        expect(stateOf(before, "claude")?._tag).toBe("Ready")
        yield* installer.signIn(claude)
        expect(computer.signIns).toEqual(["claude-ai-login"])
        computer.signInProblem = "the window was closed"
        const failure = yield* Effect.flip(installer.signIn(claude))
        expect(failure.reason).toBe("the window was closed")
      }),
    )
  })

  test("a second signIn opens the page again and stops the first one", async () => {
    const userSignsIn = Deferred.makeUnsafe<void>()
    const computer = newComputer({
      agents: [claude],
      signedOut: new Set(["claude-agent-acp"]),
      userSignsIn,
    })
    const thePageIsOpen = (setup: ComputerSetup) => stateOf(setup, "claude")?._tag === "InProgress"
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const first = yield* Effect.forkChild(Effect.flip(installer.signIn(claude)))
        yield* waitForSignIns(computer, 1)
        const second = yield* Effect.forkChild(installer.signIn(claude))
        expect((yield* Fiber.join(first)).reason).toBe("The sign-in was stopped.")
        yield* waitForSignIns(computer, 2)
        expect(thePageIsOpen(yield* watchUntil(installer, thePageIsOpen))).toBe(true)
        yield* Deferred.succeed(userSignsIn, undefined)
        yield* Fiber.join(second)
        yield* watchUntil(installer, (setup) => stateOf(setup, "claude")?._tag === "Ready")
      }),
    )
  })

  test("two presses at the same time leave one sign-in, and the setup shows it", async () => {
    const computer = newComputer({
      agents: [claude],
      signedOut: new Set(["claude-agent-acp"]),
      userSignsIn: Deferred.makeUnsafe<void>(),
    })
    const shown = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const press = Effect.forkChild(Effect.exit(installer.signIn(claude)))
        const first = yield* press
        yield* waitForSignIns(computer, 1)
        const second = yield* press
        yield* press
        yield* Fiber.join(first)
        yield* Fiber.join(second)
        yield* waitForSignIns(computer, 3)
        yield* Effect.sleep("20 millis")
        return yield* Stream.runHead(installer.watch)
      }),
    )
    expect(stateOf(Option.getOrThrow(shown), "claude")?._tag).toBe("InProgress")
  })

  test("a sign-in goes on when the tab that asked for it closes", async () => {
    const userSignsIn = Deferred.makeUnsafe<void>()
    const computer = newComputer({
      agents: [claude],
      signedOut: new Set(["claude-agent-acp"]),
      userSignsIn,
    })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const askedByTheTab = yield* Effect.forkChild(installer.signIn(claude))
        yield* waitForSignIns(computer, 1)
        yield* Fiber.interrupt(askedByTheTab)
        yield* Deferred.succeed(userSignsIn, undefined)
        yield* watchUntil(installer, (setup) => stateOf(setup, "claude")?._tag === "Ready")
      }),
    )
  })

  test("an added agent whose adapter is gone is not ready, and the install brings it back", async () => {
    const computer = newComputer({ agents: [claude], adaptersAreGone: true })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const before = yield* watchUntil(installer, isSettled)
        expect(stateOf(before, "claude")).toEqual({ _tag: "Failed", reason: "not on the PATH" })
        yield* installer.install({ agents: [claude] })
        yield* watchUntil(installer, (setup) => stateOf(setup, "claude")?._tag === "Ready")
      }),
    )
    expect(computer.installed).toEqual(["claude adapter"])
  })

  test("a watching tab sees a change that came from outside", async () => {
    const computer = newComputer({ forge: "managed", agents: [claude] })
    const disconnectForge = Effect.sync(() => {
      delete computer.forge
    })
    await withInstaller(computer, (installer) =>
      installer.watch.pipe(
        Stream.tap(() => disconnectForge),
        Stream.takeUntil((setup) => stateOf(setup, "forge")?._tag === "Missing"),
        Stream.runDrain,
      ),
    )
  })
})
