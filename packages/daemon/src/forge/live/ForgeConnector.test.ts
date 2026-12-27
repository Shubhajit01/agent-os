import { describe, expect, test } from "bun:test"
import type { LocalForgeContainerState } from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, Redacted } from "effect"
import { ToolProbe } from "../../lifecycle/index.ts"
import { DockerUnavailable } from "../Errors.ts"
import { ForgeConnectionStore, type SavedConnection } from "../ForgeConnectionStore.ts"
import { ForgeConnector } from "../ForgeConnector.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { LocalForgeContainer } from "../LocalForgeContainer.ts"
import { ForgeConnectorLive } from "./ForgeConnectorLive.ts"

const MANAGED_URL = "http://127.0.0.1:3330"
const EXTERNAL_URL = "https://git.example.com"

/** A world of fakes: a saved connection, a forge that knows some tokens, a container. */
const world = (opts: {
  saved?: SavedConnection
  docker?: boolean
  dockerDown?: boolean
  state?: LocalForgeContainerState
  reachable?: boolean
  tokens?: Record<string, string>
}) => {
  const log: string[] = []
  let saved = opts.saved
  let state: LocalForgeContainerState = opts.state ?? "absent"
  const tokens = { ...(opts.tokens ?? {}) }
  let issued = 0
  const down = () => new DockerUnavailable({ reason: "engine down" })

  const layer = ForgeConnectorLive.pipe(
    Layer.provide([
      Layer.succeed(ForgeConnectionStore, {
        get: Effect.sync(() => Option.fromNullishOr(saved)),
        save: (s) =>
          Effect.sync(() => {
            saved = s
            log.push(`save ${Redacted.value(s.token)}`)
          }),
        remove: Effect.sync(() => {
          saved = undefined
          log.push("remove")
        }),
      }),
      Layer.succeed(ForgeHealthCheck, {
        check: ({ url, token }) =>
          Effect.map(DateTime.now, (checkedAt) => {
            const up = (opts.reachable ?? true) && (url !== MANAGED_URL || state === "running")
            if (!up)
              return { reachable: false, authenticated: false, problem: "no answer", checkedAt }
            if (Option.isNone(token)) return { reachable: true, authenticated: false, checkedAt }
            const user = tokens[Redacted.value(token.value)]
            return user === undefined
              ? {
                  reachable: true,
                  authenticated: false,
                  problem: "the forge refused the token",
                  checkedAt,
                }
              : { reachable: true, authenticated: true, user, serverVersion: "1.26.4", checkedAt }
          }),
      }),
      Layer.succeed(LocalForgeContainer, {
        state: Effect.suspend(() =>
          opts.dockerDown ? Effect.fail(down()) : Effect.succeed(state),
        ),
        start: Effect.suspend(() => {
          if (opts.dockerDown) return Effect.fail(down())
          log.push(`start ${state}`)
          state = "running"
          return Effect.succeed({ url: MANAGED_URL })
        }),
        issueToken: Effect.sync(() => {
          issued++
          const t = `tok-${issued}`
          tokens[t] = "agent-os"
          log.push(`issue ${t}`)
          return { user: "agent-os", token: Redacted.make(t) }
        }),
        stop: Effect.sync(() => {
          state = "stopped"
          log.push("stop")
        }),
        remove: Effect.die("unused"),
      }),
      Layer.succeed(ToolProbe, {
        find: (name) =>
          Effect.succeed({
            name,
            path: opts.docker === false ? undefined : `/usr/bin/${name}`,
            version: undefined,
          }),
      }),
    ]),
  )
  const run = <A, E>(f: (c: ForgeConnector["Service"]) => Effect.Effect<A, E>) =>
    Effect.runPromise(Effect.flatMap(ForgeConnector, f).pipe(Effect.provide(layer)))
  return { run, log, saved: () => saved, state: () => state }
}

const savedConnection = (
  mode: "managed" | "external",
  token: string,
  url = mode === "managed" ? MANAGED_URL : EXTERNAL_URL,
): SavedConnection => ({
  connection: {
    provider: "gitea",
    mode,
    url,
    user: "agent-os",
    connectedAt: DateTime.makeUnsafe("2026-12-01T00:00:00.000Z"),
  },
  token: Redacted.make(token),
})

const managed = { provider: "gitea" as const, target: { _tag: "Managed" as const } }
const external = (token: string, url = EXTERNAL_URL) => ({
  provider: "gitea" as const,
  target: { _tag: "External" as const, url, token: Redacted.make(token) },
})

describe("ForgeConnectorLive.connect (managed)", () => {
  test("first time: start the container, issue a token, check it, save", async () => {
    const w = world({})
    const status = await w.run((c) => c.connect(managed))
    expect(w.log).toEqual(["start absent", "issue tok-1", "save tok-1"])
    expect(status).toMatchObject({
      connection: { mode: "managed", url: MANAGED_URL, user: "agent-os" },
      health: { reachable: true, authenticated: true },
      container: "running",
    })
  })

  test("again: the saved token still works, so no new token", async () => {
    const w = world({
      saved: savedConnection("managed", "old"),
      state: "stopped",
      tokens: { old: "agent-os" },
    })
    const status = await w.run((c) => c.connect(managed))
    expect(w.log).toEqual(["start stopped", "save old"])
    expect(DateTime.formatIso(status.connection.connectedAt)).toBe("2026-12-01T00:00:00.000Z")
  })

  test("again, but Gitea refuses the saved token: a new token is issued", async () => {
    const w = world({ saved: savedConnection("managed", "revoked"), state: "running" })
    await w.run((c) => c.connect(managed))
    expect(w.log).toEqual(["start running", "issue tok-1", "save tok-1"])
  })

  test("no docker command: DockerUnavailable, nothing saved", async () => {
    const w = world({ docker: false })
    const error = await w.run((c) => Effect.flip(c.connect(managed)))
    expect(error._tag).toBe("DockerUnavailable")
    expect(w.saved()).toBeUndefined()
  })

  test("connected to an external forge: ForgeAlreadyConnected", async () => {
    const w = world({ saved: savedConnection("external", "t") })
    const error = await w.run((c) => Effect.flip(c.connect(managed)))
    expect(error).toMatchObject({ _tag: "ForgeAlreadyConnected", url: EXTERNAL_URL })
  })
})

describe("ForgeConnectorLive.connect (external)", () => {
  test("a good token: checked, then saved", async () => {
    const w = world({ tokens: { good: "alice" } })
    const status = await w.run((c) => c.connect(external("good")))
    expect(status.connection).toMatchObject({ mode: "external", url: EXTERNAL_URL, user: "alice" })
    expect(w.log).toEqual(["save good"])
  })

  test("a refused token: ForgeAuthFailed, nothing saved", async () => {
    const w = world({})
    const error = await w.run((c) => Effect.flip(c.connect(external("bad"))))
    expect(error).toMatchObject({ _tag: "ForgeAuthFailed", url: EXTERNAL_URL })
    expect(w.saved()).toBeUndefined()
  })

  test("no answer: ForgeUnreachable, nothing saved", async () => {
    const w = world({ reachable: false, tokens: { good: "alice" } })
    const error = await w.run((c) => Effect.flip(c.connect(external("good"))))
    expect(error._tag).toBe("ForgeUnreachable")
    expect(w.saved()).toBeUndefined()
  })

  test("the same URL again replaces the token; another URL is ForgeAlreadyConnected", async () => {
    const w = world({ saved: savedConnection("external", "old"), tokens: { new: "alice" } })
    await w.run((c) => c.connect(external("new")))
    expect(w.log).toEqual(["save new"])
    const error = await w.run((c) =>
      Effect.flip(c.connect(external("new", "https://other.example"))),
    )
    expect(error._tag).toBe("ForgeAlreadyConnected")
  })

  test("errors never hold the token", async () => {
    const w = world({})
    const error = await w.run((c) => Effect.flip(c.connect(external("s3cret-token"))))
    expect(JSON.stringify(error)).not.toContain("s3cret-token")
  })
})

describe("ForgeConnectorLive.status", () => {
  test("not connected: ForgeNotConnected", async () => {
    const error = await world({}).run((c) => Effect.flip(c.status))
    expect(error._tag).toBe("ForgeNotConnected")
  })

  test("managed and stopped: shows it, and never starts the container", async () => {
    const w = world({
      saved: savedConnection("managed", "t"),
      state: "stopped",
      tokens: { t: "agent-os" },
    })
    const status = await w.run((c) => c.status)
    expect(status).toMatchObject({ container: "stopped", health: { reachable: false } })
    expect(w.log).toEqual([])
  })

  test("managed with Docker down: no container field, health shows the problem", async () => {
    const w = world({ saved: savedConnection("managed", "t"), dockerDown: true })
    const status = await w.run((c) => c.status)
    expect(status.container).toBeUndefined()
    expect(status.health.reachable).toBe(false)
  })
})

describe("ForgeConnectorLive.startConnectedForge", () => {
  test("nothing saved: does nothing", async () => {
    const w = world({})
    expect(Option.isNone(await w.run((c) => c.startConnectedForge))).toBe(true)
    expect(w.log).toEqual([])
  })

  test("managed and stopped (after a reboot): starts it, then checks", async () => {
    const w = world({
      saved: savedConnection("managed", "t"),
      state: "stopped",
      tokens: { t: "agent-os" },
    })
    const status = await w.run((c) => c.startConnectedForge)
    expect(w.log).toEqual(["start stopped"])
    expect(Option.getOrThrow(status)).toMatchObject({
      container: "running",
      health: { authenticated: true },
    })
  })

  test("managed and running: waits until the forge in it answers", async () => {
    const w = world({
      saved: savedConnection("managed", "t"),
      state: "running",
      tokens: { t: "agent-os" },
    })
    await w.run((c) => c.startConnectedForge)
    expect(w.log).toEqual(["start running"])
  })

  test("Docker down: never fails, returns the status with the reason", async () => {
    const w = world({ saved: savedConnection("managed", "t"), dockerDown: true })
    const status = await w.run((c) => c.startConnectedForge)
    expect(Option.getOrThrow(status).health).toMatchObject({
      reachable: false,
      problem: "engine down",
    })
  })

  test("external: only checks", async () => {
    const w = world({ saved: savedConnection("external", "t"), tokens: { t: "alice" } })
    const status = await w.run((c) => c.startConnectedForge)
    expect(Option.getOrThrow(status).health.user).toBe("alice")
    expect(w.log).toEqual([])
  })
})

describe("ForgeConnectorLive.disconnect", () => {
  test("managed: removes the connection and stops the container", async () => {
    const w = world({ saved: savedConnection("managed", "t"), state: "running" })
    await w.run((c) => c.disconnect)
    expect(w.log).toEqual(["remove", "stop"])
  })

  test("external: removes the connection only", async () => {
    const w = world({ saved: savedConnection("external", "t") })
    await w.run((c) => c.disconnect)
    expect(w.log).toEqual(["remove"])
  })

  test("not connected: ForgeNotConnected", async () => {
    const error = await world({}).run((c) => Effect.flip(c.disconnect))
    expect(error._tag).toBe("ForgeNotConnected")
  })
})
