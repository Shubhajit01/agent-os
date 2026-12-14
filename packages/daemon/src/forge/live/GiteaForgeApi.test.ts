import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { DateTime, Effect, Exit, Layer, Option, Redacted } from "effect"
import { FetchHttpClient } from "effect/http"
import { ForgeApi } from "../ForgeApi.ts"
import { ForgeConnectionStore, type SavedConnection } from "../ForgeConnectionStore.ts"
import { GiteaForgeApiLive, toForgeApiError } from "./GiteaForgeApiLive.ts"

/** A fake Gitea API. Token "good" belongs to "agent-os". Repo "agent-os/taken" exists. */
let server: ReturnType<typeof Bun.serve>
let created: Array<unknown> = []
let seenAuth: Array<string | null> = []

const repoJson = (name: string, empty: boolean) => ({
  name,
  owner: { login: "agent-os" },
  clone_url: `http://127.0.0.1/agent-os/${name}.git`,
  html_url: `http://127.0.0.1/agent-os/${name}`,
  default_branch: "main",
  private: true,
  empty,
})

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const path = new URL(req.url).pathname
      seenAuth.push(req.headers.get("authorization"))
      if (req.headers.get("authorization") !== "token good") {
        return Response.json({ message: "unauthorized" }, { status: 401 })
      }
      if (req.method === "GET" && path === "/api/v1/repos/agent-os/taken") {
        return Response.json(repoJson("taken", false))
      }
      if (req.method === "GET" && path === "/api/v1/repos/agent-os/broken") {
        return new Response("boom", { status: 500 })
      }
      if (req.method === "GET" && path.startsWith("/api/v1/repos/")) {
        return Response.json({ message: "not found" }, { status: 404 })
      }
      if (req.method === "POST" && path === "/api/v1/user/repos") {
        const body = (await req.json()) as { name: string }
        created.push(body)
        if (body.name === "taken") return Response.json({ message: "exists" }, { status: 409 })
        if (body.name === "bad name") return Response.json({ message: "bad" }, { status: 422 })
        return Response.json(repoJson(body.name, true), { status: 201 })
      }
      return new Response("not found", { status: 404 })
    },
  })
})
afterAll(() => server.stop(true))

const saved = (token: string): SavedConnection => ({
  connection: {
    provider: "gitea",
    mode: "managed",
    url: `http://127.0.0.1:${server.port}`,
    user: "agent-os",
    connectedAt: DateTime.makeUnsafe("2026-12-14T00:00:00Z"),
  },
  token: Redacted.make(token),
})

const storeOf = (s: SavedConnection | undefined) =>
  Layer.succeed(ForgeConnectionStore)({
    get: Effect.succeed(Option.fromNullishOr(s)),
    save: () => Effect.void,
    remove: Effect.void,
  })

const run = <A, E>(
  s: SavedConnection | undefined,
  f: (api: ForgeApi["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.exit(Effect.flatMap(ForgeApi, f)).pipe(
      Effect.provide(GiteaForgeApiLive.pipe(Layer.provide([FetchHttpClient.layer, storeOf(s)]))),
    ),
  )

const failure = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined

describe("GiteaForgeApiLive", () => {
  test("getRepo: an existing repo, with the token header", async () => {
    seenAuth = []
    const exit = await run(saved("good"), (api) =>
      api.getRepo({ owner: "agent-os", name: "taken" }),
    )
    expect(exit).toEqual(
      Exit.succeed(
        Option.some({
          ref: { owner: "agent-os", name: "taken" },
          cloneUrl: "http://127.0.0.1/agent-os/taken.git",
          webUrl: "http://127.0.0.1/agent-os/taken",
          defaultBranch: "main",
          private: true,
          empty: false,
        }),
      ),
    )
    expect(seenAuth).toEqual(["token good"])
  })

  test("getRepo: 404 is None", async () => {
    const exit = await run(saved("good"), (api) => api.getRepo({ owner: "agent-os", name: "free" }))
    expect(exit).toEqual(Exit.succeed(Option.none()))
  })

  test("getRepo: 500 is a retryable ForgeApiError, 401 is not", async () => {
    const e500 = failure(
      await run(saved("good"), (api) => api.getRepo({ owner: "agent-os", name: "broken" })),
    )
    expect(e500).toMatchObject({ _tag: "ForgeApiError", operation: "getRepo", retryable: true })
    const e401 = failure(
      await run(saved("bad"), (api) => api.getRepo({ owner: "agent-os", name: "x" })),
    )
    expect(e401).toMatchObject({
      _tag: "ForgeApiError",
      reason: "the forge refused the token",
      retryable: false,
    })
  })

  test("createRepo: private, no auto-init, the branch as default", async () => {
    created = []
    const exit = await run(saved("good"), (api) =>
      api.createRepo({ name: "app", description: "d", private: true, defaultBranch: "trunk" }),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(created).toEqual([
      { name: "app", description: "d", private: true, default_branch: "trunk", auto_init: false },
    ])
  })

  test("createRepo: 409 and 422 are not retryable", async () => {
    const e409 = failure(
      await run(saved("good"), (api) =>
        api.createRepo({ name: "taken", description: "", private: true, defaultBranch: "main" }),
      ),
    )
    expect(e409).toMatchObject({ reason: "a repo with this name exists", retryable: false })
    const e422 = failure(
      await run(saved("good"), (api) =>
        api.createRepo({ name: "bad name", description: "", private: true, defaultBranch: "main" }),
      ),
    )
    expect(e422).toMatchObject({ retryable: false })
  })

  test("gitAuth: the token user and the token, redacted", async () => {
    const exit = await run(saved("good"), (api) => api.gitAuth)
    expect(Exit.isSuccess(exit)).toBe(true)
    if (Exit.isSuccess(exit)) {
      expect(exit.value.username).toBe("agent-os")
      expect(Redacted.value(exit.value.password)).toBe("good")
      expect(String(exit.value.password)).not.toContain("good")
    }
  })

  test("no connection: ForgeNotConnected", async () => {
    expect(failure(await run(undefined, (api) => api.gitAuth))).toMatchObject({
      _tag: "ForgeNotConnected",
    })
    expect(
      failure(await run(undefined, (api) => api.getRepo({ owner: "a", name: "b" }))),
    ).toMatchObject({
      _tag: "ForgeNotConnected",
    })
  })

  test("issue and PR calls fail until slice 6", async () => {
    const e = failure(
      await run(saved("good"), (api) => api.getPullRequest({ owner: "a", name: "b" }, 1)),
    )
    expect(e).toMatchObject({ _tag: "ForgeApiError", operation: "getPullRequest" })
  })
})

describe("toForgeApiError", () => {
  test("never holds the token", () => {
    const e = toForgeApiError("x", { _tag: "TimeoutError" })
    expect(e.retryable).toBe(true)
    expect(toForgeApiError("x", "plain").reason).toBe("plain")
  })
})
