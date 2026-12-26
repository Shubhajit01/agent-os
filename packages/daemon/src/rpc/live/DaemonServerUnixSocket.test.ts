import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type {
  DiscussionAnswer,
  DiscussionId,
  ProjectId,
  RequirementId,
  RequirementMessageText,
  RequirementText,
  TaskId,
} from "@agent-os/domain"
import { DaemonCoreRpcs, DaemonServedRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Effect, Exit, Fiber, Layer, Option, Schema, Stream } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Consent, DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { socketAnswers } from "../../lifecycle/index.ts"
import { serveDaemon } from "../../main/index.ts"
import { VERSION } from "../../version.ts"
import { DaemonClient } from "../DaemonClient.ts"
import { DaemonClientUnixSocket } from "./DaemonClientUnixSocket.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-server-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const socket = () => join(root, "daemon.sock")

const env = (dir: string) => HomeAt(dir).pipe(Layer.provideMerge(BunServices.layer))

const setup = (dir: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        yield* Schema.decodeEffect(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env(dir))))),
  )

type Client = RpcClient.FromGroup<typeof DaemonCoreRpcs, RpcClientError.RpcClientError>

const withClient = <A, E>(use: (c: Client) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    return yield* use(yield* RpcClient.make(DaemonCoreRpcs))
  }).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socket() })),
        Layer.provide(BunServices.layer),
      ),
    ),
  )

/** Starts the server in a fiber and waits until the socket answers. */
const start = Effect.gen(function* () {
  const fiber = yield* Effect.forkDetach(serveDaemon.pipe(Effect.provide(env(root))))
  for (let i = 0; i < 100; i++) {
    if (yield* socketAnswers(socket())) return fiber
    yield* Effect.sleep("20 millis")
  }
  return fiber
})

describe("DaemonServerUnixSocket", () => {
  test("serves status and doctor, then stops on shutdown and cleans up", async () => {
    await setup(root)
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        const status = yield* withClient((c) => c["daemon.status"]())
        expect(status.version).toBe(VERSION)
        expect(status.pid).toBe(process.pid)
        expect(status.home).toBe(root)
        expect(status.deviceId).toMatch(/^dmn_/)
        expect(status.deviceName.length).toBeGreaterThan(0)

        const tools = yield* withClient((c) => c["daemon.doctor"]())
        expect(tools.map((t) => t.name)).toEqual(["git", "docker", "claude-agent-acp", "codex-acp"])
        expect(tools.find((t) => t.name === "git")?.required).toBe(true)

        yield* withClient((c) => c["daemon.shutdown"]())
        const exit = yield* Fiber.await(fiber)
        expect(Exit.isSuccess(exit)).toBe(true)
      }),
    )
    expect(existsSync(socket())).toBe(false)
    expect(existsSync(join(root, "daemon.pid"))).toBe(false)
  })

  test("daemon.logs gives the log of the daemon, and a failed call is in it with its reason", async () => {
    await setup(root)
    const unknownRequirement = {
      project: `prj_01JF${"0".repeat(21)}1` as ProjectId,
      requirement: `req_01JF${"0".repeat(21)}1` as RequirementId,
    }
    const failedCall = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        const entry = yield* Effect.flatMap(RpcClient.make(DaemonServedRpcs), (client) =>
          Effect.gen(function* () {
            yield* Effect.exit(client["requirement.get"](unknownRequirement))
            return yield* client["daemon.logs"]().pipe(
              Stream.flatMap(Stream.fromIterable),
              Stream.filter((logged) => logged.message === "requirement.get failed"),
              Stream.runHead,
            )
          }),
        ).pipe(
          Effect.scoped,
          Effect.provide(
            RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
              Layer.provide(RpcSerialization.layerNdjson),
              Layer.provide(BunSocket.layerNet({ path: socket() })),
              Layer.provide(BunServices.layer),
            ),
          ),
        )
        yield* withClient((c) => c["daemon.shutdown"]())
        yield* Fiber.await(fiber)
        return entry
      }),
    )
    expect(Option.getOrThrow(failedCall)).toMatchObject({
      level: "Warning",
      details: expect.stringContaining("NotFound"),
    })
    expect(await readFile(join(root, "daemon.log"), "utf8")).toContain("agent-os daemon stopping")
  })

  test("refuses to start before setup (device guard)", async () => {
    const exit = await Effect.runPromiseExit(serveDaemon.pipe(Effect.provide(env(root))))
    expect(Exit.isFailure(exit)).toBe(true)
    expect(String(exit)).toContain("HomeNotSetUp")
    expect(await Effect.runPromise(socketAnswers(socket()))).toBe(false)
  })

  test("a second daemon on the same home is refused", async () => {
    await setup(root)
    await Effect.runPromise(
      Effect.gen(function* () {
        const first = yield* start
        const second = yield* Effect.exit(serveDaemon.pipe(Effect.provide(env(root))))
        expect(Exit.isFailure(second)).toBe(true)
        expect(String(second)).toContain("DaemonAlreadyRunning")
        const status = yield* withClient((c) => c["daemon.status"]())
        expect(status.pid).toBe(process.pid)
        yield* withClient((c) => c["daemon.shutdown"]())
        yield* Fiber.await(first)
      }),
    )
  })

  test("a second daemon that is refused does not release the tasks of the running one", async () => {
    await setup(root)
    const P = `prj_01JF${"0".repeat(21)}1` as ProjectId
    const R = `req_01JF${"0".repeat(21)}1`
    const T = `tsk_01JF${"0".repeat(21)}1` as TaskId
    const forge = {
      provider: "gitea",
      url: "http://forge",
      owner: "me",
      name: "app",
      branch: "main",
    }
    const spec = { title: "t", instructions: "", acceptanceCriteria: [], provides: [], needs: [] }
    const status = await Effect.runPromise(
      Effect.gen(function* () {
        const first = yield* start
        const db = new Database(join(root, "agent-os.sqlite"))
        db.run("INSERT INTO projects (id, repo, name, created_at, forge) VALUES (?, ?, ?, ?, ?)", [
          P,
          "/work/app",
          "app",
          new Date(0).toISOString(),
          JSON.stringify(forge),
        ])
        db.run(
          "INSERT INTO requirements (project_id, id, version, text, status) VALUES (?, ?, 1, 'r', 'planned')",
          [P, R],
        )
        db.run(
          `INSERT INTO tasks (project_id, id, requirement_id, requirement_version, spec, status,
            claimed_by, lease_until, attempts) VALUES (?, ?, ?, 1, ?, 'running', ?, ?, 1)`,
          [
            P,
            T,
            R,
            JSON.stringify({ ...spec, uses: [], alters: [], writes: [] }),
            "dmn_01JF0000000000000000000001",
            Date.now() + 3_600_000,
          ],
        )
        db.close()
        const second = yield* Effect.exit(serveDaemon.pipe(Effect.provide(env(root))))
        expect(String(second)).toContain("DaemonAlreadyRunning")
        const check = new Database(join(root, "agent-os.sqlite"))
        const row = check.query("SELECT status FROM tasks WHERE id = ?").get(T) as {
          status: string
        }
        check.close()
        yield* withClient((c) => c["daemon.shutdown"]())
        yield* Fiber.await(first)
        return row.status
      }),
    )
    expect(status).toBe("running")
  })

  test("serves the slice 5 and 5b requirement and discussion RPCs end to end", async () => {
    await setup(root)
    const P = `prj_01JF${"0".repeat(21)}1` as ProjectId
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        // The daemon made and migrated the database; add a project record as init would.
        const db = new Database(join(root, "agent-os.sqlite"))
        db.run("INSERT INTO projects (id, repo, name, created_at, forge) VALUES (?, ?, ?, ?, ?)", [
          P,
          "/work/app",
          "app",
          new Date(0).toISOString(),
          JSON.stringify({
            provider: "gitea",
            url: "http://forge",
            owner: "me",
            name: "app",
            branch: "main",
          }),
        ])
        db.close()
        const client = yield* DaemonClient
        const added = yield* client.requirementAdd(P, "Login" as RequirementText)
        const list = yield* client.requirementList(P)
        const detail = yield* client.requirementGet(P, added.id)
        const open = yield* client.discussionList(P)
        const unknownProject = yield* Effect.flip(
          client.requirementAdd(`prj_01JF${"0".repeat(21)}2` as ProjectId, "x" as RequirementText),
        )
        const unknownQuestion = yield* Effect.flip(
          client.discussionAnswer(
            P,
            `dsc_01JF${"0".repeat(21)}1` as DiscussionId,
            "y" as DiscussionAnswer,
          ),
        )
        // Slice 5b: no agent yet, so a turn fails before anything is stored.
        const noAgent = yield* Effect.flip(
          client.requirementChat(P, added.id, "Magic link" as RequirementMessageText),
        )
        const messages = yield* client.requirementMessages(P, added.id)
        const notStructured = yield* Effect.flip(client.requirementLock(P, added.id))
        yield* client.shutdown
        yield* Fiber.await(fiber)
        return {
          added,
          list,
          detail,
          open,
          unknownProject,
          unknownQuestion,
          noAgent,
          messages,
          notStructured,
        }
      }).pipe(Effect.provide(DaemonClientUnixSocket.pipe(Layer.provide(env(root))))),
    )
    expect(result.added).toMatchObject({ version: 1, text: "Login", status: "draft" })
    expect(result.list.map((r) => r.id)).toEqual([result.added.id])
    expect(result.detail).toMatchObject({
      openDiscussions: [],
      tasks: [],
      progress: { done: 0, total: 0 },
    })
    expect(result.open).toEqual([])
    expect(result.unknownProject).toMatchObject({ _tag: "ApiError", code: "ProjectNotFound" })
    expect(result.unknownQuestion).toMatchObject({ _tag: "ApiError", code: "DiscussionNotFound" })
    expect(result.noAgent).toMatchObject({ _tag: "ApiError", code: "AgentNotFound" })
    expect(result.messages).toEqual([])
    expect(result.notStructured).toMatchObject({ _tag: "ApiError", code: "NotStructured" })
  })

  test("serves the slice 6a planning RPCs end to end", async () => {
    await setup(root)
    const P = `prj_01JF${"0".repeat(21)}1` as ProjectId
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        const db = new Database(join(root, "agent-os.sqlite"))
        db.run("INSERT INTO projects (id, repo, name, created_at, forge) VALUES (?, ?, ?, ?, ?)", [
          P,
          "/work/app",
          "app",
          new Date(0).toISOString(),
          JSON.stringify({
            provider: "gitea",
            url: "http://forge",
            owner: "me",
            name: "app",
            branch: "main",
          }),
        ])
        const client = yield* DaemonClient
        const draft = yield* client.requirementAdd(P, "Login" as RequirementText)
        const locked = yield* client.requirementAdd(P, "Logout" as RequirementText)
        // Lock the second one as req lock would after a refinement chat.
        db.run(
          "UPDATE requirements SET status = 'locked', structured = ?, locked_at = ? WHERE id = ?",
          [
            JSON.stringify({ goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] }),
            new Date(0).toISOString(),
            locked.id,
          ],
        )
        db.close()
        const notLocked = yield* Effect.flip(client.requirementPlan(P, draft.id))
        // No agent yet: the plan fails before the agent turn, and nothing is stored.
        const noAgent = yield* Effect.flip(client.requirementPlan(P, locked.id))
        const tasks = yield* client.taskList(P)
        yield* client.shutdown
        yield* Fiber.await(fiber)
        return { notLocked, noAgent, tasks }
      }).pipe(Effect.provide(DaemonClientUnixSocket.pipe(Layer.provide(env(root))))),
    )
    expect(result.notLocked).toMatchObject({ _tag: "ApiError", code: "RequirementNotLocked" })
    expect(result.noAgent).toMatchObject({ _tag: "ApiError", code: "AgentNotFound" })
    expect(result.tasks).toEqual([])
  })

  test("serves the slice 6b run, config and log RPCs end to end", async () => {
    await setup(root)
    const P = `prj_01JF${"0".repeat(21)}1` as ProjectId
    const T = `tsk_01JF${"0".repeat(21)}1` as TaskId
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        const db = new Database(join(root, "agent-os.sqlite"))
        db.run("INSERT INTO projects (id, repo, name, created_at, forge) VALUES (?, ?, ?, ?, ?)", [
          P,
          "/work/app",
          "app",
          new Date(0).toISOString(),
          JSON.stringify({
            provider: "gitea",
            url: "http://forge",
            owner: "me",
            name: "app",
            branch: "main",
          }),
        ])
        db.close()
        const client = yield* DaemonClient
        const first = yield* client.schedulerStatus(P)
        const paused = yield* client.schedulerPause(P)
        const resumed = yield* client.schedulerResume(P)
        const set = yield* client.settingsSet("execution.parallel", "3")
        const got = yield* client.settingsGet
        const invalid = yield* Effect.flip(client.settingsSet("execution.parallel", "0"))
        const after = yield* client.schedulerStatus(P)
        // No claim on an unknown task: no forge access.
        const noClaim = yield* Effect.flip(client.gitCredential(P, T, "forge"))
        const logs = yield* Stream.runCollect(client.taskLogs(P, T, undefined))
        yield* client.shutdown
        yield* Fiber.await(fiber)
        return { first, paused, resumed, set, got, invalid, after, noClaim, logs }
      }).pipe(Effect.provide(DaemonClientUnixSocket.pipe(Layer.provide(env(root))))),
    )
    expect(result.first).toMatchObject({ paused: false, parallel: 2, inFlight: [] })
    expect(result.first.review?._tag).toBeDefined()
    expect(result.paused).toMatchObject({ paused: true, reason: { _tag: "PausedByUser" } })
    expect(result.resumed.paused).toBe(false)
    expect(result.set["execution.parallel"]).toBe(3)
    expect(result.got).toEqual(result.set)
    expect(result.invalid).toMatchObject({ _tag: "ApiError", code: "InvalidSetting" })
    expect(result.after.parallel).toBe(3)
    expect(result.noClaim).toMatchObject({ _tag: "ApiError" })
    expect(result.logs).toEqual([])
  })
})
