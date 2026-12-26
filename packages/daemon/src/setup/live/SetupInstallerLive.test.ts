import { describe, expect, test } from "bun:test"
import {
  type Agent,
  AgentName,
  type ComputerSetup,
  computerIsReady,
  type ForgeStatus,
} from "@agent-os/domain"
import { DateTime, Deferred, Effect, Layer, Redacted, Stream } from "effect"
import { AgentAdapters, Agents } from "../../agent/index.ts"
import { ForgeAlreadyConnected, ForgeConnector, ForgeNotConnected } from "../../forge/index.ts"
import { DockerDesktop, DockerNotReady, type DockerState } from "../DockerDesktop.ts"
import { GitInstaller } from "../GitInstaller.ts"
import { SetupInstaller } from "../SetupInstaller.ts"
import { makeSetupInstaller } from "./SetupInstallerLive.ts"

const claude = AgentName.make("claude")
const codex = AgentName.make("codex")
const now = DateTime.makeUnsafe("2026-12-26T10:00:00Z")

/** A computer that the fake ports read and change. */
interface FakeComputer {
  dockerRuns: boolean
  dockerProblem?: string
  dockerInstallHasABug?: boolean
  forge?: "managed" | "external"
  forgeAnswers: boolean
  readonly agents: Array<AgentName>
  readonly installed: Array<string>
  /** Docker's install waits here when it is given. */
  dockerCanFinish?: Deferred.Deferred<void>
}

const newComputer = (state: Partial<FakeComputer> = {}): FakeComputer => ({
  dockerRuns: false,
  forgeAnswers: true,
  agents: [],
  installed: [],
  ...state,
})

const forgeStatusOf = (computer: FakeComputer): ForgeStatus => {
  const answers = computer.forgeAnswers && (computer.forge === "external" || computer.dockerRuns)
  return {
    connection: {
      provider: "gitea",
      mode: computer.forge ?? "managed",
      url: "http://127.0.0.1:3330",
      user: "agent-os",
      connectedAt: now,
    },
    health: { reachable: answers, authenticated: answers, checkedAt: now },
  }
}

const agentNamed = (name: AgentName) => ({ name }) as Agent

const portsOf = (computer: FakeComputer) =>
  Layer.mergeAll(
    Layer.succeed(GitInstaller, {
      state: Effect.succeed({ _tag: "Ready" } as const),
      install: () => Effect.void,
    }),
    Layer.succeed(DockerDesktop, {
      state: Effect.sync(
        (): DockerState =>
          computer.dockerRuns ? { _tag: "Ready" } : { _tag: "Missing", canInstall: true },
      ),
      installAndStart: (showWork) =>
        Effect.gen(function* () {
          yield* showWork({ _tag: "Downloading", receivedBytes: 1, totalBytes: 2 })
          if (computer.dockerCanFinish) yield* Deferred.await(computer.dockerCanFinish)
          if (computer.dockerInstallHasABug) return yield* Effect.die("a bug in the install")
          if (computer.dockerProblem !== undefined)
            return yield* new DockerNotReady({ reason: computer.dockerProblem })
          computer.installed.push("docker")
          computer.dockerRuns = true
        }),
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
      ensureOnStart: Effect.die("not used"),
      disconnect: Effect.die("not used"),
    }),
    Layer.succeed(AgentAdapters, {
      commandSearchPath: "",
      needsInstall: () => Effect.succeed(true),
      install: (name) => Effect.sync(() => void computer.installed.push(`${name} adapter`)),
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
    }),
  )

const withInstaller = <A, E>(
  computer: FakeComputer,
  use: (installer: SetupInstaller["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(SetupInstaller, use).pipe(
      Effect.provide(
        makeSetupInstaller({ timeBetweenLooks: "10 millis" }).pipe(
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

const stateOf = (setup: ComputerSetup, name: string) =>
  [...setup.parts, ...setup.agents].find((line) => line.name === name)?.state

const isSettled = (setup: ComputerSetup) =>
  setup.parts.length > 0 &&
  [...setup.parts, ...setup.agents].every(({ state }) => state._tag !== "InProgress")

describe("SetupInstallerLive", () => {
  test("one install makes the computer ready: Docker first, then the managed forge, and each agent", async () => {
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
      "docker",
      "managed forge",
    ])
    expect(computer.installed).toContain("claude adapter")
  })

  test("a tab sees the download, and that the forge waits for Docker; a stop leaves nothing in progress", async () => {
    const computer = newComputer({ dockerCanFinish: Deferred.makeUnsafe<void>() })
    const { during, afterTheStop } = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [] })
        const during = yield* watchUntil(
          installer,
          (setup) => stateOf(setup, "docker")?._tag === "InProgress",
        )
        yield* installer.stopInstall
        return { during, afterTheStop: yield* watchUntil(installer, isSettled) }
      }),
    )
    expect(stateOf(during, "docker")).toEqual({
      _tag: "InProgress",
      work: { _tag: "Downloading", receivedBytes: 1, totalBytes: 2 },
    })
    expect(stateOf(during, "forge")).toEqual({
      _tag: "InProgress",
      work: { _tag: "WaitingForDocker" },
    })
    expect(stateOf(afterTheStop, "docker")).toEqual({ _tag: "Missing", canInstall: true })
    expect(stateOf(afterTheStop, "forge")).toEqual({ _tag: "Missing", canInstall: true })
    expect(computer.installed).toEqual([])
  })

  test("a failed Docker keeps its reason, does not stop an agent, and a new install tries again", async () => {
    const computer = newComputer({ dockerProblem: "no network" })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [claude] })
        const failed = yield* watchUntil(
          installer,
          (setup) => isSettled(setup) && stateOf(setup, "claude")?._tag === "Ready",
        )
        expect(stateOf(failed, "docker")).toEqual({ _tag: "Failed", reason: "no network" })
        expect(stateOf(failed, "forge")).toEqual({ _tag: "Missing", canInstall: true })
        delete computer.dockerProblem
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [] })
        yield* watchUntil(installer, computerIsReady)
      }),
    )
  })

  test("the user's own forge needs no Docker", async () => {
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
    expect(computer.installed).not.toContain("docker")
  })

  test("a bug in the Docker install does not leave the forge waiting for Docker", async () => {
    const computer = newComputer({ dockerInstallHasABug: true })
    const settled = await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [claude] })
        return yield* watchUntil(
          installer,
          (setup) => isSettled(setup) && stateOf(setup, "claude")?._tag === "Ready",
        )
      }),
    )
    expect(stateOf(settled, "forge")).toEqual({ _tag: "Missing", canInstall: true })
  })

  test("the user's own forge that is down stays, and Docker is not installed for a managed one", async () => {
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

  test("an old failure does not come back after the part was ready", async () => {
    const computer = newComputer({ dockerProblem: "no network" })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ forge: { _tag: "Managed" }, agents: [] })
        yield* watchUntil(installer, (setup) => stateOf(setup, "docker")?._tag === "Failed")
        computer.dockerRuns = true
        yield* watchUntil(installer, (setup) => stateOf(setup, "docker")?._tag === "Ready")
        computer.dockerRuns = false
        const later = yield* watchUntil(
          installer,
          (setup) => stateOf(setup, "docker")?._tag !== "Ready",
        )
        expect(stateOf(later, "docker")).toEqual({ _tag: "Missing", canInstall: true })
      }),
    )
  })

  test("with no forge choice, a stopped managed forge starts again", async () => {
    const computer = newComputer({ forge: "managed", agents: [claude, codex] })
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        const before = yield* watchUntil(installer, isSettled)
        expect(stateOf(before, "forge")).toEqual({ _tag: "Stopped", canStart: true })
        yield* installer.install({ agents: [] })
        yield* watchUntil(installer, computerIsReady)
      }),
    )
    expect(computer.installed).toEqual(["docker", "managed forge"])
  })

  test("with no forge choice and no connected forge, adding an agent does not install Docker", async () => {
    const computer = newComputer()
    await withInstaller(computer, (installer) =>
      Effect.gen(function* () {
        yield* installer.install({ agents: [codex] })
        yield* watchUntil(installer, (setup) => stateOf(setup, "codex")?._tag === "Ready")
      }),
    )
    expect(computer.installed).toEqual(["codex adapter"])
  })

  test("a watching tab sees a change that came from outside", async () => {
    const computer = newComputer({ dockerRuns: true, forge: "managed", agents: [claude] })
    const quitDocker = Effect.sync(() => {
      computer.dockerRuns = false
    })
    await withInstaller(computer, (installer) =>
      installer.watch.pipe(
        Stream.tap(() => quitDocker),
        Stream.takeUntil((setup) => stateOf(setup, "docker")?._tag === "Missing"),
        Stream.runDrain,
      ),
    )
  })
})
