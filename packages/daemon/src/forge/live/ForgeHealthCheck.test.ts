import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Effect, Fiber, Layer, Option, Redacted } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestClock } from "effect/testing"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { ForgeHealthCheckLive, HEALTH_CALL_TIMEOUT } from "./ForgeHealthCheckLive.ts"

/** A fake Gitea API on a free port. The token "good" belongs to user "agent-os". */
let server: ReturnType<typeof Bun.serve>
let seenAuth: Array<string | null> = []
/** Resolves when the fake server gets a call on /slow (it never answers it). */
let slowCalled = Promise.withResolvers<void>()
beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const path = new URL(req.url).pathname
      if (path.startsWith("/notgitea")) return new Response("<html>", { status: 404 })
      if (path.startsWith("/slow")) {
        slowCalled.resolve()
        await Bun.sleep(10_000)
        return new Response("{}")
      }
      if (path === "/api/v1/version") return Response.json({ version: "1.25.2" })
      if (path === "/api/v1/user") {
        const auth = req.headers.get("authorization")
        seenAuth.push(auth)
        if (auth === "token good") return Response.json({ login: "agent-os", id: 1 })
        if (auth === "token broken") return new Response("boom", { status: 500 })
        return Response.json({ message: "token is required" }, { status: 401 })
      }
      return new Response("not found", { status: 404 })
    },
  })
})
afterAll(() => server.stop(true))

const base = () => `http://127.0.0.1:${server.port}`

const check = (url: string, token?: string, provider: "gitea" | "github" = "gitea") =>
  Effect.runPromise(
    Effect.flatMap(ForgeHealthCheck, (h) =>
      h.check({
        provider,
        url,
        token: token === undefined ? Option.none() : Option.some(Redacted.make(token)),
      }),
    ).pipe(Effect.provide(ForgeHealthCheckLive.pipe(Layer.provide(FetchHttpClient.layer)))),
  )

describe("ForgeHealthCheckLive (Gitea)", () => {
  test("a good token: reachable, authenticated, version and user", async () => {
    seenAuth = []
    const health = await check(base(), "good")
    expect(health).toMatchObject({
      reachable: true,
      authenticated: true,
      serverVersion: "1.25.2",
      user: "agent-os",
    })
    expect(health.problem).toBeUndefined()
    expect(seenAuth).toEqual(["token good"])
  })

  test("no token: checks reachability only, and sends no token", async () => {
    seenAuth = []
    const health = await check(base())
    expect(health).toMatchObject({ reachable: true, authenticated: false, serverVersion: "1.25.2" })
    expect(seenAuth).toEqual([])
  })

  test("a refused token: reachable, not authenticated, the problem says so", async () => {
    const health = await check(base(), "wrong")
    expect(health).toMatchObject({
      reachable: true,
      authenticated: false,
      problem: "the forge refused the token",
    })
  })

  test("a server error on the token check is a problem with the status", async () => {
    const health = await check(base(), "broken")
    expect(health.problem).toBe("the token check answered HTTP 500")
  })

  test("nothing listening: not reachable", async () => {
    const health = await check("http://127.0.0.1:1", "good")
    expect(health.reachable).toBe(false)
    expect(health.problem).toStartWith("cannot reach http://127.0.0.1:1")
  })

  test("a server that is not Gitea: not reachable, the problem says so", async () => {
    const health = await check(`${base()}/notgitea`, "good")
    expect(health).toMatchObject({ reachable: false, authenticated: false })
    expect(health.problem).toContain("HTTP 404")
  })

  test("a problem never holds the token", async () => {
    for (const url of [base(), "http://127.0.0.1:1", `${base()}/notgitea`]) {
      const health = await check(url, "s3cret-token")
      expect(JSON.stringify(health)).not.toContain("s3cret-token")
    }
  })

  test("github is not supported yet", async () => {
    const health = await check(base(), "good", "github")
    expect(health.problem).toContain("not supported")
  })

  test("a server that does not answer: stops after the time limit", async () => {
    slowCalled = Promise.withResolvers<void>()
    // The TestClock moves the 5 s limit only when the call waits on the server.
    const health = await Effect.runPromise(
      Effect.gen(function* () {
        const h = yield* ForgeHealthCheck
        const fiber = yield* Effect.forkChild(
          h.check({
            provider: "gitea",
            url: `${base()}/slow`,
            token: Option.some(Redacted.make("good")),
          }),
        )
        yield* Effect.promise(() => slowCalled.promise)
        yield* TestClock.adjust(HEALTH_CALL_TIMEOUT)
        return yield* Fiber.join(fiber)
      }).pipe(
        Effect.provide(
          Layer.merge(
            ForgeHealthCheckLive.pipe(Layer.provide(FetchHttpClient.layer)),
            TestClock.layer(),
          ),
        ),
      ),
    )
    expect(health.reachable).toBe(false)
    expect(health.problem).toContain("no answer in 5s")
  })
})
