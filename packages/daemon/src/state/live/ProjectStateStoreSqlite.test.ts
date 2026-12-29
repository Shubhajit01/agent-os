import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chmod, mkdtemp, realpath, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type Actor,
  type Change,
  type Contract,
  type DeviceId,
  type DiscussionId,
  type HistoryPage,
  type HistoryPosition,
  type ProjectId,
  type RepoPath,
  type RequirementId,
  type RequirementMessageText,
  type RequirementName,
  RequirementNumber,
  type RequirementText,
  type RequirementVersion,
  type TaskId,
  TaskNumber,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Exit, Fiber, Layer, Schema, type Scope, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { AgentRow, SavedAgentFactRow } from "../../agent/index.ts"
import { ProjectChatMessageRow, ProjectChatSessionRow } from "../../chat/index.ts"
import {
  Consent,
  DeviceGuard,
  DeviceGuardLive,
  DeviceIdentity,
  DeviceRow,
  HomeAt,
} from "../../device/index.ts"
import { ForgeRow } from "../../forge/index.ts"
import { PermissionRuleRow, ProjectAutonomyRow } from "../../permission/index.ts"
import { AppRunCommandRow, ProjectCommandsRow, ProjectRow } from "../../project/index.ts"
import { RequirementChatSessionRow } from "../../requirement/index.ts"
import { FileSecretsConsentRow } from "../../secrets/index.ts"
import { SettingRow } from "../../settings/index.ts"
import { AgentRunRow } from "../../spending/index.ts"
import { DaemonEvents } from "../DaemonEvents.ts"
import { ProjectStateStore } from "../ProjectStateStore.ts"
import { MIGRATIONS } from "./migrations.ts"
import { ProjectStateStoreSqlite } from "./ProjectStateStoreSqlite.ts"
import { TABLES } from "./rows.ts"
import { makeStateDatabaseSqlite, STATE_FILE } from "./StateDatabaseSqlite.ts"

const PULL_REQUEST = { title: "feat: do it", body: "did it" }

let base: string
let home: string
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "agent-os-store-")))
  home = join(base, "home")
})
afterEach(() => rm(base, { recursive: true, force: true }))

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const Q = `prj_${ulid(2)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const OLD_R = `req_${ulid(0)}` as RequirementId
const NEW_R = `req_${ulid(2)}` as RequirementId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId
const D = `dsc_${ulid(1)}` as DiscussionId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const me: Actor = { kind: "daemon", id: DEVICE }
const v = (n: number) => n as RequirementVersion
const spec = {
  title: "Do it",
  instructions: "",
  acceptanceCriteria: [],
  provides: [],
  needs: [],
  uses: [],
  alters: [],
  writes: ["README.md" as RepoPath],
}

const guardLayer = DeviceGuardLive.pipe(
  Layer.provide(
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: { NODE_ENV: "test", HOME: "/nowhere" } })),
  ),
)

const identity = Layer.succeed(DeviceIdentity, {
  deviceId: DEVICE,
  name: "test",
  createdAt: new Date(0),
})

const setUpHome = () =>
  Effect.gen(function* () {
    const guard = yield* DeviceGuard
    yield* guard.setup(
      yield* Schema.decodeEffect(Consent)({
        via: "flag",
        at: new Date().toISOString(),
        adoptExisting: false,
      }),
    )
  }).pipe(
    Effect.provide(
      guardLayer.pipe(Layer.provideMerge(HomeAt(home)), Layer.provideMerge(BunServices.layer)),
    ),
  )

/** A fresh ProjectStateStore on the temp home (set up with consent), with a TestClock. */
const run = <A, E>(
  f: (
    s: ProjectStateStore["Service"],
    events: DaemonEvents["Service"],
  ) => Effect.Effect<A, E, TestClock.TestClock | Scope.Scope>,
  migrations = MIGRATIONS,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* setUpHome()
      return yield* Effect.scoped(
        Effect.gen(function* () {
          return yield* f(yield* ProjectStateStore, yield* DaemonEvents)
        }).pipe(
          Effect.provide(
            ProjectStateStoreSqlite.pipe(
              Layer.provide(identity),
              Layer.provide(makeStateDatabaseSqlite(migrations)),
              Layer.provide(guardLayer),
              Layer.provideMerge(HomeAt(home)),
              Layer.provide(BunServices.layer),
            ),
          ),
        ),
      )
    }).pipe(Effect.provide(TestClock.layer())),
  )

const apply = (s: ProjectStateStore["Service"], change: Change, project = P) =>
  s.applyChange(project, change, me)

/** Shapes and locks requirement R: only a locked requirement is planned. */
const lock = (s: ProjectStateStore["Service"]) =>
  Effect.gen(function* () {
    yield* apply(s, {
      type: "requirement.shaped",
      payload: {
        requirement: R,
        structured: { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] },
      },
    })
    yield* apply(s, { type: "requirement.locked", payload: { requirement: R } })
  })

/** Task `i` writes its own file, so no two tasks conflict unless a test says so. */
const specOf = (i: number, writes: ReadonlyArray<string> = [`src/t${i}.ts`]) => ({
  ...spec,
  writes: writes.map((w) => w as RepoPath),
})

/** A requirement, locked, with tasks 1..n planned, and the edges given (`from` waits for `to`). */
const plan = (
  s: ProjectStateStore["Service"],
  n: number,
  edges: ReadonlyArray<[number, number]> = [],
) =>
  Effect.gen(function* () {
    yield* apply(s, {
      type: "requirement.created",
      payload: { requirement: R, text: "Login" as RequirementText },
    })
    yield* lock(s)
    yield* s.transaction(
      Effect.gen(function* () {
        for (let i = 1; i <= n; i++) {
          yield* apply(s, {
            type: "task.planned",
            payload: { task: T(i), requirement: R, version: v(1), spec: specOf(i) },
          })
        }
        for (const [from, to] of edges) {
          yield* apply(s, { type: "task.edge.added", payload: { from: T(from), to: T(to) } })
        }
      }),
    )
  })

const failure = <A, E>(effect: Effect.Effect<A, E, TestClock.TestClock>) =>
  Effect.map(Effect.exit(effect), (exit) =>
    Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined,
  )

/** Every table of the state database, with the row schema of the Layer that uses it. */
const ALL_TABLES = {
  ...TABLES,
  device: { row: DeviceRow, generated: [] },
  projects: { row: ProjectRow, generated: [] },
  forge: { row: ForgeRow, generated: [] },
  file_secrets_consent: { row: FileSecretsConsentRow, generated: [] },
  agents: { row: AgentRow, generated: [] },
  saved_agent_facts: { row: SavedAgentFactRow, generated: [] },
  settings: { row: SettingRow, generated: [] },
  permission_rules: { row: PermissionRuleRow, generated: [] },
  project_autonomy: { row: ProjectAutonomyRow, generated: [] },
  agent_runs: { row: AgentRunRow, generated: [] },
  project_commands: { row: ProjectCommandsRow, generated: [] },
  app_run_commands: { row: AppRunCommandRow, generated: [] },
  requirement_chat_sessions: { row: RequirementChatSessionRow, generated: [] },
  project_chat_messages: { row: ProjectChatMessageRow, generated: ["position"] },
  project_chat_sessions: { row: ProjectChatSessionRow, generated: [] },
}

const migrationIds = () => {
  const db = new Database(join(home, STATE_FILE), { readonly: true })
  const ids = db.query("SELECT migration_id AS id FROM effect_sql_migrations ORDER BY 1").all()
  db.close()
  return ids
}

const migrationsUpTo = (last: number) =>
  Object.fromEntries(Object.entries(MIGRATIONS).filter(([id]) => Number.parseInt(id, 10) <= last))

describe("ProjectStateStoreSqlite: file and migrations", () => {
  test("makes ~/.agent-os/agent-os.sqlite with every migration; a second open changes nothing", async () => {
    await run((s) => s.requirements(P))
    await run((s) => s.requirements(P))
    expect(migrationIds()).toEqual(Object.keys(MIGRATIONS).map((_, i) => ({ id: i + 1 })))
    expect(existsSync(join(home, `${STATE_FILE}.before-2`))).toBe(false)
  })

  test("only this user can read the file and its WAL files (0600), also a file made before", async () => {
    await run((s) => s.requirements(P))
    await chmod(join(home, STATE_FILE), 0o644)
    await run((s) => s.requirements(P))
    const db = new Database(join(home, STATE_FILE))
    db.run("CREATE TABLE t (x TEXT) STRICT")
    for (const name of [STATE_FILE, `${STATE_FILE}-wal`, `${STATE_FILE}-shm`]) {
      expect({ name, mode: (await stat(join(home, name))).mode & 0o777 }).toEqual({
        name,
        mode: 0o600,
      })
    }
    db.close()
  })

  test("a write waits for another process's write lock (busy timeout)", async () => {
    await run((s) => s.requirements(P))
    // Another process (bun:sqlite blocks this thread while it waits) holds the lock for 300 ms.
    const holder = Bun.spawn(
      [
        process.execPath,
        "-e",
        `const { Database } = require("bun:sqlite")
         const db = new Database(process.argv[1])
         db.run("BEGIN IMMEDIATE")
         console.log("locked")
         setTimeout(() => { db.run("COMMIT"); db.close() }, 300)`,
        join(home, STATE_FILE),
      ],
      { stdout: "pipe" },
    )
    const reader = holder.stdout.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("locked")
    const started = Date.now()
    await run((s) =>
      apply(s, {
        type: "requirement.created",
        payload: { requirement: R, text: "Login" as RequirementText },
      }),
    )
    expect(Date.now() - started).toBeGreaterThanOrEqual(150)
    expect(await holder.exited).toBe(0)
    expect((await run((s) => s.requirements(P))).map((r) => r.id)).toEqual([R])
  })

  test("the file is in WAL mode", async () => {
    await run((s) => s.requirements(P))
    const db = new Database(join(home, STATE_FILE), { readonly: true })
    const mode = db.query("PRAGMA journal_mode").get()
    db.close()
    expect(mode).toEqual({ journal_mode: "wal" })
  })

  test("before a migration, a copy of the file with its data is kept", async () => {
    await run((s) =>
      apply(s, {
        type: "requirement.created",
        payload: { requirement: R, text: "Login" as RequirementText },
      }),
    )
    const n = Object.keys(MIGRATIONS).length + 1
    const next = {
      ...MIGRATIONS,
      [`${n}_extra`]: Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`CREATE TABLE extra (id TEXT PRIMARY KEY) STRICT`
      }),
    }
    expect((await run((s) => s.requirements(P), next)).map((r) => r.id)).toEqual([R])
    expect(migrationIds()).toEqual(Array.from({ length: n }, (_, i) => ({ id: i + 1 })))
    const copy = new Database(join(home, `${STATE_FILE}.before-${n}`), { readonly: true })
    expect(copy.query("SELECT id FROM requirements").all()).toEqual([{ id: R }])
    expect(copy.query("SELECT max(migration_id) AS n FROM effect_sql_migrations").get()).toEqual({
      n: n - 1,
    })
    copy.close()
  })

  test("migration 14 limits the effort of an agent with no limit to Medium, and keeps a chosen limit", async () => {
    const throughMigration13 = Object.fromEntries(
      Object.entries(MIGRATIONS).filter(([id]) => Number.parseInt(id, 10) <= 13),
    )
    await run((s) => s.requirements(P), throughMigration13)
    const before = new Database(join(home, STATE_FILE))
    const addAgent = (id: string, modelSettings?: string) =>
      before.run(
        `INSERT INTO agents (id, name, launch, added_at, is_default${modelSettings ? ", model_settings" : ""})
         VALUES (?, ?, '{"_tag":"Acp","command":"x","args":[]}', '2026-12-27T00:00:00Z', 0${modelSettings ? ", ?" : ""})`,
        modelSettings ? [id, id, modelSettings] : [id, id],
      )
    addAgent("agent_with_no_limit")
    addAgent(
      "agent_up_to_high",
      '{"modelChoice":{"_tag":"Auto"},"effortLimit":{"_tag":"UpTo","effort":"high"}}',
    )
    before.close()
    await run((s) => s.requirements(P), migrationsUpTo(20))
    const after = new Database(join(home, STATE_FILE), { readonly: true })
    const settings = after
      .query("SELECT id, json(model_settings) AS settings FROM agents ORDER BY id")
      .all() as Array<{ id: string; settings: string }>
    after.close()
    expect(settings.map(({ id, settings }) => ({ id, settings: JSON.parse(settings) }))).toEqual([
      {
        id: "agent_up_to_high",
        settings: { modelChoice: { _tag: "Auto" }, effortLimit: { _tag: "UpTo", effort: "high" } },
      },
      {
        id: "agent_with_no_limit",
        settings: {
          modelChoice: { _tag: "AgentsOwnChoice" },
          effortLimit: { _tag: "UpTo", effort: "medium" },
        },
      },
    ])
  })

  test("migration 21 gives Auto to an agent with the agent's own choice, and keeps one model", async () => {
    await run((s) => s.requirements(P), migrationsUpTo(20))
    const before = new Database(join(home, STATE_FILE))
    const addAgent = (id: string, modelChoice: string) =>
      before.run(
        `INSERT INTO agents (id, name, launch, added_at, is_default, model_settings)
         VALUES (?, ?, '{"_tag":"Acp","command":"x","args":[]}', '2026-12-27T00:00:00Z', 0, ?)`,
        [id, id, `{"modelChoice":${modelChoice},"effortLimit":{"_tag":"UpTo","effort":"medium"}}`],
      )
    addAgent("agent_own_choice", '{"_tag":"AgentsOwnChoice"}')
    addAgent("agent_one_model", '{"_tag":"OneModel","model":"sonnet"}')
    before.close()
    await run((s) => s.requirements(P))
    const after = new Database(join(home, STATE_FILE), { readonly: true })
    const choices = after
      .query(
        "SELECT id, json_extract(model_settings, '$.modelChoice._tag') AS tag FROM agents ORDER BY id",
      )
      .all()
    after.close()
    expect(choices).toEqual([
      { id: "agent_one_model", tag: "OneModel" },
      { id: "agent_own_choice", tag: "Auto" },
    ])
  })

  test("migration 16 numbers the old requirements and tasks of each project by age; new ones go on", async () => {
    const throughMigration15 = Object.fromEntries(
      Object.entries(MIGRATIONS).filter(([id]) => Number.parseInt(id, 10) <= 15),
    )
    await run((s) => s.openDiscussions(P), throughMigration15)
    const before = new Database(join(home, STATE_FILE))
    const addRequirement = (project: ProjectId, id: string) =>
      before.run(
        `INSERT INTO requirements (project_id, id, version, text, status) VALUES (?, ?, 1, 'Old', 'locked')`,
        [project, id],
      )
    const addTask = (id: TaskId) =>
      before.run(
        `INSERT INTO tasks (project_id, id, requirement_id, requirement_version, spec, status)
         VALUES (?, ?, ?, 1, ?, 'planned')`,
        [P, id, OLD_R, JSON.stringify(spec)],
      )
    addRequirement(P, OLD_R)
    addRequirement(Q, OLD_R)
    addTask(T(2))
    addTask(T(1))
    before.close()
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 0)
        yield* apply(s, {
          type: "task.planned",
          payload: { task: T(3), requirement: R, version: v(1), spec: specOf(3) },
        })
        return {
          p: (yield* s.requirements(P)).map((r) => [r.id, r.number]),
          q: (yield* s.requirements(Q)).map((r) => [r.id, r.number]),
          tasks: (yield* s.tasks(P)).map((t) => [t.id, t.number]),
        }
      }),
    )
    expect(result.p).toEqual([
      [OLD_R, RequirementNumber.make(1)],
      [R, RequirementNumber.make(2)],
    ])
    expect(result.q).toEqual([[OLD_R, RequirementNumber.make(1)]])
    expect(result.tasks).toEqual([1, 2, 3].map((i) => [T(i), TaskNumber.make(i)]))
  })

  test("a database that a newer agent-os migrated: DatabaseFromNewerAgentOs, and nothing changes", async () => {
    await run((s) =>
      apply(s, {
        type: "requirement.created",
        payload: { requirement: R, text: "Login" as RequirementText },
      }),
    )
    const known = Object.keys(MIGRATIONS).length
    const newer = {
      ...MIGRATIONS,
      [`${known + 1}_newer`]: Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`CREATE TABLE newer (id TEXT PRIMARY KEY) STRICT`
      }),
    }
    await run((s) => s.requirements(P), newer)
    const older = await run((s) => s.requirements(P)).then(
      () => "opened",
      (error: unknown) => String(error),
    )
    expect(older).toContain("DatabaseFromNewerAgentOs")
    expect(migrationIds()).toHaveLength(known + 1)
    expect(existsSync(join(home, `${STATE_FILE}.before-${known}`))).toBe(false)
  })

  test("4_agent_drivers: an agent row of 3_agents becomes an ACP launch", async () => {
    const before = Object.fromEntries(
      Object.entries(MIGRATIONS).filter(([id]) => Number.parseInt(id, 10) < 4),
    )
    await run((s) => s.requirements(P), before)
    const db = new Database(join(home, STATE_FILE))
    db.run(`INSERT INTO agents VALUES
      ('agt_1', 'claude', 'claude-agent-acp', '["--x"]', 1, NULL, NULL, '2026-12-16T10:00:00Z', 1)`)
    db.close()
    await run((s) => s.requirements(P))
    const after = new Database(join(home, STATE_FILE), { readonly: true })
    const rows = after.query("SELECT name, launch, protocol_version, is_default FROM agents").all()
    after.close()
    expect(rows).toEqual([
      {
        name: "claude",
        launch: '{"_tag":"Acp","command":"claude-agent-acp","args":["--x"]}',
        protocol_version: 1,
        is_default: 1,
      },
    ])
  })

  test("each table has exactly the columns of its row schema", async () => {
    await run((s) => s.requirements(P))
    const db = new Database(join(home, STATE_FILE), { readonly: true })
    for (const [table, { row, generated }] of Object.entries(ALL_TABLES)) {
      const columns = db
        .query<{ name: string }, []>(`SELECT name FROM pragma_table_info('${table}')`)
        .all()
        .map((c) => c.name)
      expect({ table, columns: columns.sort() }).toEqual({
        table,
        // The encoded side of the row schema: column names, plus the ones SQLite makes.
        columns: [...Object.keys(row.from.fields), ...generated].sort(),
      })
    }
    const tables = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'effect_sql_migrations'",
      )
      .all()
      .map((t) => t.name)
    expect(tables.sort()).toEqual(Object.keys(ALL_TABLES).sort())
    db.close()
  })
})

describe("ProjectStateStoreSqlite: plan, claim, run, review, done", () => {
  test("a failed task fails its requirement at once, also while another task runs", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 2)
        yield* s.claim(P, T(1), "10 minutes")
        yield* s.claim(P, T(2), "10 minutes")
        yield* apply(s, { type: "task.failed", payload: { task: T(1), note: "tests fail" } })
        const failed = (yield* s.requirement(P, R)).status
        const running = (yield* s.task(P, T(2))).status
        yield* apply(s, {
          type: "task.done",
          payload: { task: T(2), result: { kind: "no-change", note: "already there" } },
        })
        return { failed, running, after: (yield* s.requirement(P, R)).status }
      }),
    )
    expect(result).toEqual({ failed: "failed", running: "claimed", after: "failed" })
  })

  test("the whole path of a task, with the ready queue and the requirement status", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 2, [[2, 1]])
        const ready1 = (yield* s.readyTasks(P)).map((t) => t.id)
        const claimed = yield* s.claim(P, T(1), "10 minutes")
        const again = yield* failure(s.claim(P, T(1), "10 minutes"))
        yield* apply(s, {
          type: "task.verified",
          payload: { task: T(1), pullRequest: PULL_REQUEST },
        })
        yield* apply(s, {
          type: "pr.linked",
          payload: { task: T(1), pr: 12, url: "http://forge/pulls/12" },
        })
        const inReview = yield* s.task(P, T(1))
        yield* apply(s, {
          type: "task.done",
          payload: { task: T(1), result: { kind: "merged", commit: "abc" } },
        })
        const ready2 = (yield* s.readyTasks(P)).map((t) => t.id)
        const planned = (yield* s.requirement(P, R)).status
        yield* s.claim(P, T(2), "10 minutes")
        yield* apply(s, {
          type: "task.done",
          payload: { task: T(2), result: { kind: "no-change", note: "already there" } },
        })
        const done = yield* s.requirement(P, R)
        const t2 = yield* s.task(P, T(2))
        return { ready1, claimed, again, inReview, ready2, planned, done, t2 }
      }),
    )
    expect(result.ready1).toEqual([T(1)])
    expect(result.claimed).toMatchObject({ status: "claimed", claimedBy: DEVICE, attempts: 1 })
    expect(result.claimed.leaseUntil).toBeDefined()
    expect(result.again).toMatchObject({ _tag: "TaskAlreadyClaimed", holder: DEVICE })
    expect(result.inReview).toMatchObject({
      status: "in_review",
      pr: { number: 12, url: "http://forge/pulls/12" },
      pullRequestText: PULL_REQUEST,
      reworkRounds: 0,
    })
    expect(result.inReview.claimedBy).toBeUndefined()
    expect(result.ready2).toEqual([T(2)])
    expect(result.planned).toBe("planned")
    expect(result.done.status).toBe("done")
    expect(result.t2).toMatchObject({ status: "done", note: "already there", dependsOn: [T(1)] })
  })

  test("task.rework.needed: back to planned with the PR kept, at most MAX_REWORK_ROUNDS times", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1, [])
        const notInReview = yield* failure(
          apply(s, {
            type: "task.rework.needed",
            payload: { task: T(1), reason: "conflict", details: "src/a.ts" },
          }),
        )
        const sendBack = Effect.gen(function* () {
          yield* s.claim(P, T(1), "10 minutes")
          yield* apply(s, {
            type: "task.verified",
            payload: { task: T(1), pullRequest: PULL_REQUEST },
          })
          yield* apply(s, {
            type: "pr.linked",
            payload: { task: T(1), pr: 12, url: "http://forge/pulls/12" },
          })
          yield* apply(s, {
            type: "task.rework.needed",
            payload: { task: T(1), reason: "checks-failed", details: "test" },
          })
        })
        yield* sendBack
        const sentBackOnce = yield* s.task(P, T(1))
        const readyAgain = (yield* s.readyTasks(P)).map((t) => t.id)
        yield* sendBack
        yield* sendBack
        const fourthTime = yield* failure(sendBack)
        return { notInReview, sentBackOnce, readyAgain, fourthTime }
      }),
    )
    expect(result.notInReview).toMatchObject({ _tag: "InvalidChange" })
    expect(result.sentBackOnce).toMatchObject({
      status: "planned",
      pr: { number: 12 },
      reworkRounds: 1,
      note: "checks-failed: test",
    })
    expect(result.sentBackOnce.claimedBy).toBeUndefined()
    expect(result.readyAgain).toEqual([T(1)])
    expect(result.fourthTime).toMatchObject({
      _tag: "InvalidChange",
      reason: expect.stringContaining("went back to the agent 3 times"),
    })
  })

  test("task.retried: a failed task is planned again, and its limits start again", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        const notFailed = yield* failure(
          apply(s, { type: "task.retried", payload: { task: T(1) } }),
        )
        yield* s.claim(P, T(1), "10 minutes")
        yield* apply(s, {
          type: "task.attempt.failed",
          payload: { task: T(1), note: "broken pipe" },
        })
        const afterFailedAttempt = yield* s.task(P, T(1))
        yield* s.claim(P, T(1), "10 minutes")
        yield* apply(s, { type: "task.failed", payload: { task: T(1), note: "the agent gave up" } })
        const requirementAfterFailure = yield* s.requirement(P, R)
        yield* apply(s, { type: "task.retried", payload: { task: T(1) } })
        const retried = yield* s.task(P, T(1))
        const requirementAfterRetry = yield* s.requirement(P, R)
        const ready = (yield* s.readyTasks(P)).map((task) => task.id)
        return {
          notFailed,
          afterFailedAttempt,
          requirementAfterFailure,
          retried,
          requirementAfterRetry,
          ready,
        }
      }),
    )
    expect(result.notFailed).toMatchObject({
      _tag: "InvalidChange",
      reason: "TASK-1 did not fail: it is planned",
    })
    expect(result.afterFailedAttempt).toMatchObject({
      status: "planned",
      note: "broken pipe",
      failedAttempts: 1,
    })
    expect(result.afterFailedAttempt.claimedBy).toBeUndefined()
    expect(result.requirementAfterFailure.status).toBe("failed")
    expect(result.retried).toMatchObject({
      status: "planned",
      attempts: 2,
      attemptsBeforeLastRetry: 2,
      failedAttempts: 0,
      reworkRounds: 0,
    })
    expect(result.retried.note).toBeUndefined()
    expect(result.requirementAfterRetry.status).toBe("planned")
    expect(result.ready).toEqual([T(1)])
  })

  test("task.retried: refused when the requirement ended or another task does the work", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        const providesLogin = { ...specOf(1), provides: ["rpc:login" as Contract] }
        const planProviderOfLogin = (task: TaskId) =>
          apply(s, {
            type: "task.planned",
            payload: { task, requirement: R, version: v(1), spec: providesLogin },
          })
        yield* planProviderOfLogin(T(2))
        yield* planProviderOfLogin(T(3))
        for (const task of [T(1), T(2)]) {
          yield* apply(s, { type: "task.failed", payload: { task, note: "no" } })
        }
        const workIsDoneByOther = yield* failure(
          apply(s, { type: "task.retried", payload: { task: T(2) } }),
        )
        yield* apply(s, { type: "task.discarded", payload: { task: T(3) } })
        yield* apply(s, { type: "requirement.cancelled", payload: { requirement: R } })
        const requirementEnded = yield* failure(
          apply(s, { type: "task.retried", payload: { task: T(1) } }),
        )
        return { workIsDoneByOther, requirementEnded }
      }),
    )
    expect(result.workIsDoneByOther).toMatchObject({
      reason: "TASK-3 does the work of TASK-2 now",
    })
    expect(result.requirementEnded).toMatchObject({
      reason: "REQ-1 was cancelled, so its tasks do not start again",
    })
  })

  test("claim: TaskNotFound, and TaskNotClaimable for a task that is not ready", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 2, [[2, 1]])
        return [
          yield* failure(s.claim(P, T(9), "1 minute")),
          yield* failure(s.claim(P, T(2), "1 minute")),
        ]
      }),
    )
    expect(result[0]).toMatchObject({ _tag: "TaskNotFound" })
    expect(result[1]).toMatchObject({ _tag: "TaskNotClaimable", status: "planned" })
  })

  test("daemon start: releaseTasksOfStoppedDaemon releases claimed and running tasks before their lease ends", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 3)
        yield* s.claim(P, T(1), "5 minutes")
        yield* s.claim(P, T(2), "5 minutes")
        yield* apply(s, { type: "task.started", payload: { task: T(2), attempt: 1 } })
        const released = yield* s.releaseTasksOfStoppedDaemon(P)
        const tasks = yield* s.tasks(P)
        const ready = (yield* s.readyTasks(P)).map((t) => t.id)
        return { released, tasks, ready }
      }),
    )
    expect(result.released).toEqual([T(1), T(2)])
    for (const task of result.tasks) {
      expect(task).toMatchObject({ status: "planned" })
      expect(task.claimedBy).toBeUndefined()
    }
    expect(result.tasks[1]).toMatchObject({ note: "the daemon stopped" })
    expect(result.ready).toEqual([T(1), T(2), T(3)])
  })

  test("an expired lease: releaseTasksWithExpiredClaims releases the task, and it is ready again", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* s.claim(P, T(1), "1 minute")
        yield* TestClock.adjust("30 seconds")
        yield* s.extendClaim(P, T(1), "1 minute")
        yield* TestClock.adjust("45 seconds")
        const early = yield* s.releaseTasksWithExpiredClaims(P)
        yield* TestClock.adjust("1 minute")
        const expired = yield* s.releaseTasksWithExpiredClaims(P)
        const task = yield* s.task(P, T(1))
        const ready = (yield* s.readyTasks(P)).map((t) => t.id)
        const lost = yield* failure(s.extendClaim(P, T(1), "1 minute"))
        return { early, expired, task, ready, lost }
      }),
    )
    expect(result.early).toEqual([])
    expect(result.expired).toEqual([T(1)])
    expect(result.task).toMatchObject({
      status: "planned",
      note: "lease expired",
      failedAttempts: 0,
    })
    expect(result.task.claimedBy).toBeUndefined()
    expect(result.ready).toEqual([T(1)])
    expect(result.lost).toMatchObject({ _tag: "ClaimLost", task: T(1) })
  })

  test("R4, R5: a conflicting task waits for the one in flight until it is done", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 0)
        yield* s.transaction(
          Effect.forEach([1, 2, 3], (i) =>
            apply(s, {
              type: "task.planned",
              payload: {
                task: T(i),
                requirement: R,
                version: v(1),
                spec: specOf(i, i === 3 ? ["src/c.ts"] : ["src/a/", `src/a/t${i}.ts`]),
              },
            }),
          ),
        )
        const first = (yield* s.readyTasks(P)).map((t) => t.id)
        yield* s.claim(P, T(1), "10 minutes")
        const held = yield* failure(s.claim(P, T(2), "10 minutes"))
        yield* apply(s, {
          type: "task.verified",
          payload: { task: T(1), pullRequest: PULL_REQUEST },
        })
        yield* apply(s, { type: "pr.linked", payload: { task: T(1), pr: 1, url: "u" } })
        const inReview = (yield* s.readyTasks(P)).map((t) => t.id)
        yield* apply(s, {
          type: "task.done",
          payload: { task: T(1), result: { kind: "merged", commit: "abc" } },
        })
        const after = (yield* s.readyTasks(P)).map((t) => t.id)
        return { first, held, inReview, after }
      }),
    )
    expect(result.first).toEqual([T(1), T(3)])
    expect(result.held).toMatchObject({ _tag: "TaskNotClaimable", task: T(2) })
    expect(result.inReview).toEqual([T(3)])
    expect(result.after).toEqual([T(2), T(3)])
  })

  test("task.started: claimed to running for the current attempt; footprint grows while running", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        const notClaimed = yield* failure(
          apply(s, { type: "task.started", payload: { task: T(1), attempt: 1 } }),
        )
        yield* s.claim(P, T(1), "1 minute")
        const early = yield* failure(
          apply(s, {
            type: "task.footprint.grown",
            payload: { task: T(1), paths: ["src/extra.ts" as RepoPath] },
          }),
        )
        const oldAttempt = yield* failure(
          apply(s, { type: "task.started", payload: { task: T(1), attempt: 0 } }),
        )
        yield* apply(s, { type: "task.started", payload: { task: T(1), attempt: 1 } })
        const running = yield* s.task(P, T(1))
        yield* apply(s, {
          type: "task.footprint.grown",
          payload: { task: T(1), paths: ["src/extra.ts" as RepoPath, "src/extra.ts" as RepoPath] },
        })
        const grown = yield* s.task(P, T(1))
        yield* s.extendClaim(P, T(1), "1 minute")
        yield* apply(s, {
          type: "task.verified",
          payload: { task: T(1), pullRequest: PULL_REQUEST },
        })
        return { notClaimed, early, oldAttempt, running, grown, end: yield* s.task(P, T(1)) }
      }),
    )
    expect(result.notClaimed).toMatchObject({ _tag: "InvalidChange" })
    expect(result.early).toMatchObject({ _tag: "InvalidChange" })
    expect(result.oldAttempt).toMatchObject({ _tag: "InvalidChange" })
    expect(result.running).toMatchObject({ status: "running", attempts: 1, claimedBy: DEVICE })
    expect(result.grown.spec.writes).toEqual([...specOf(1).writes, "src/extra.ts" as RepoPath])
    expect(result.end.status).toBe("verified")
  })
})

describe("ProjectStateStoreSqlite: guards", () => {
  test("a cycle is refused with its path; a self edge too", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 3, [
          [2, 1],
          [3, 2],
        ])
        return [
          yield* failure(apply(s, { type: "task.edge.added", payload: { from: T(1), to: T(3) } })),
          yield* failure(apply(s, { type: "task.edge.added", payload: { from: T(1), to: T(1) } })),
        ]
      }),
    )
    expect(result[0]).toMatchObject({ _tag: "CycleDetected", path: [T(1), T(3), T(2), T(1)] })
    expect(result[1]).toMatchObject({ _tag: "CycleDetected" })
  })

  test("a plan in a transaction: a bad change rolls back all of it", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, {
          type: "requirement.created",
          payload: { requirement: R, text: "Login" as RequirementText },
        })
        yield* lock(s)
        const error = yield* failure(
          s.transaction(
            Effect.gen(function* () {
              yield* apply(s, {
                type: "task.planned",
                payload: { task: T(1), requirement: R, version: v(1), spec },
              })
              yield* apply(s, {
                type: "task.planned",
                payload: { task: T(2), requirement: R, version: v(7), spec },
              })
            }),
          ),
        )
        return { error, tasks: yield* s.tasks(P), history: yield* s.history(P, T(1)) }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "InvalidChange", change: "task.planned" })
    expect(result.tasks).toEqual([])
    expect(result.history).toEqual([])
  })

  test("projects do not see each other's rows", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        return { q: yield* s.tasks(Q), p: yield* s.tasks(P) }
      }),
    )
    expect(result.q).toEqual([])
    expect(result.p.map((t) => t.id)).toEqual([T(1)])
  })
})

const structured = {
  goal: "Users log in with an email magic link",
  acceptanceCriteria: ["A link logs the user in"],
  constraints: [],
  outOfScope: ["Passwords"],
}

describe("ProjectStateStoreSqlite: refinement", () => {
  const created: Change = {
    type: "requirement.created",
    payload: { requirement: R, text: "Login" as RequirementText },
  }
  const message = (role: "user" | "agent", text: string): Change => ({
    type: "requirement.message",
    payload: { requirement: R, role, text: text as RequirementMessageText },
  })

  test("messages get seq 1, 2, ...; the latest structured form wins; lock makes it locked", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, created)
        yield* apply(s, message("user", "Add login"))
        yield* apply(s, message("agent", "Password or magic link?"))
        yield* apply(s, {
          type: "requirement.shaped",
          payload: { requirement: R, structured: { ...structured, goal: "first" } },
        })
        yield* apply(s, { type: "requirement.shaped", payload: { requirement: R, structured } })
        const draft = yield* s.requirement(P, R)
        yield* apply(s, { type: "requirement.locked", payload: { requirement: R } })
        return {
          draft,
          locked: yield* s.requirement(P, R),
          messages: yield* s.messages(P, R),
          history: (yield* s.history(P, R)).map((h) => h.change.type),
        }
      }),
    )
    expect(result.draft).toMatchObject({ status: "draft", structured })
    expect(result.draft.lockedAt).toBeUndefined()
    expect(result.locked).toMatchObject({ status: "locked", structured })
    expect(result.locked.lockedAt).toBeDefined()
    expect(result.messages.map((m) => [m.seq, m.role, m.text as string])).toEqual([
      [1, "user", "Add login"],
      [2, "agent", "Password or magic link?"],
    ])
    expect(result.history).toEqual([
      "requirement.created",
      "requirement.message",
      "requirement.message",
      "requirement.shaped",
      "requirement.shaped",
      "requirement.locked",
    ])
  })

  test("lock needs a structured form; a locked requirement takes no message, shape or lock", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, created)
        const noForm = yield* failure(
          apply(s, { type: "requirement.locked", payload: { requirement: R } }),
        )
        yield* apply(s, { type: "requirement.shaped", payload: { requirement: R, structured } })
        yield* apply(s, { type: "requirement.locked", payload: { requirement: R } })
        return {
          noForm,
          after: [
            yield* failure(apply(s, message("user", "One more thing"))),
            yield* failure(
              apply(s, { type: "requirement.shaped", payload: { requirement: R, structured } }),
            ),
            yield* failure(apply(s, { type: "requirement.locked", payload: { requirement: R } })),
          ],
          messages: yield* s.messages(P, R),
        }
      }),
    )
    expect(result.noForm).toMatchObject({ _tag: "InvalidChange", change: "requirement.locked" })
    expect(result.after.map((e) => e?._tag)).toEqual([
      "InvalidChange",
      "InvalidChange",
      "InvalidChange",
    ])
    expect(result.messages).toEqual([])
  })

  test("a message for an unknown requirement is refused", async () => {
    const error = await run((s) => failure(apply(s, message("user", "Hi"))))
    expect(error).toMatchObject({ _tag: "InvalidChange", change: "requirement.message" })
  })
})

describe("ProjectStateStoreSqlite: discussions and history", () => {
  test("an open discussion blocks its tasks and the requirement; the answer frees them", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* apply(s, {
          type: "discussion.opened",
          payload: { discussion: D, requirement: R, question: "Which login?", blocks: [T(1)] },
        })
        const blocked = {
          ready: yield* s.readyTasks(P),
          open: (yield* s.openDiscussions(P)).map((d) => d.id),
          status: (yield* s.requirement(P, R)).status,
        }
        yield* apply(s, {
          type: "discussion.resolved",
          payload: { discussion: D, answer: "Email" },
        })
        const freed = {
          ready: (yield* s.readyTasks(P)).map((t) => t.id),
          open: yield* s.openDiscussions(P),
          status: (yield* s.requirement(P, R)).status,
        }
        return { blocked, freed, history: yield* s.history(P, D) }
      }),
    )
    expect(result.blocked).toEqual({ ready: [], open: [D], status: "blocked" })
    expect(result.freed).toEqual({ ready: [T(1)], open: [], status: "planned" })
    expect(result.history.map((h) => h.change.type)).toEqual([
      "discussion.opened",
      "discussion.resolved",
    ])
  })

  test("history: one row per change, by subject, oldest first; it cannot be changed", async () => {
    const history = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* s.claim(P, T(1), "1 minute")
        return {
          task: yield* s.history(P, T(1)),
          requirement: yield* s.history(P, R),
        }
      }),
    )
    expect(history.task.map((h) => [h.subject, h.change.type, h.actor])).toEqual([
      [T(1), "task.planned", me],
      [T(1), "task.claimed", me],
    ])
    expect(history.requirement.map((h) => h.change.type)).toEqual([
      "requirement.created",
      "requirement.shaped",
      "requirement.locked",
    ])
    const db = new Database(join(home, STATE_FILE))
    expect(() => db.run("UPDATE history SET subject = 'x'")).toThrow("append-only")
    expect(() => db.run("DELETE FROM history")).toThrow("append-only")
    db.close()
  })
})

describe("ProjectStateStoreSqlite: plan only a locked requirement", () => {
  test("task.planned on a draft is refused", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, {
          type: "requirement.created",
          payload: { requirement: R, text: "Login" as RequirementText },
        })
        const error = yield* failure(
          apply(s, {
            type: "task.planned",
            payload: { task: T(1), requirement: R, version: v(1), spec },
          }),
        )
        return { error, tasks: yield* s.tasks(P) }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "InvalidChange", change: "task.planned" })
    expect(result.tasks).toEqual([])
  })
})

const STRUCTURED = { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] }

/** Requirement NEW_R, locked, that replaces R. */
const lockedReplacementOfR = (s: ProjectStateStore["Service"]) =>
  Effect.gen(function* () {
    yield* apply(s, {
      type: "requirement.created",
      payload: { requirement: NEW_R, text: "Login by link" as RequirementText, replaces: R },
    })
    yield* apply(s, {
      type: "requirement.shaped",
      payload: { requirement: NEW_R, structured: STRUCTURED },
    })
    yield* apply(s, { type: "requirement.locked", payload: { requirement: NEW_R } })
  })

/** Task 1 of R is `in_review` with PR 12. */
const putTaskOneInReview = (s: ProjectStateStore["Service"]) =>
  Effect.gen(function* () {
    yield* s.claim(P, T(1), "10 minutes")
    yield* apply(s, { type: "task.verified", payload: { task: T(1), pullRequest: PULL_REQUEST } })
    yield* apply(s, {
      type: "pr.linked",
      payload: { task: T(1), pr: 12, url: "http://forge/pulls/12" },
    })
  })

describe("ProjectStateStoreSqlite: replace and cancel a requirement (slice 8)", () => {
  test("discard the unfinished tasks, then replace: done stays, the old one is replaced", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 3)
        yield* s.claim(P, T(1), "10 minutes")
        yield* apply(s, {
          type: "task.done",
          payload: { task: T(1), result: { kind: "no-change", note: "already there" } },
        })
        yield* s.claim(P, T(2), "10 minutes")
        yield* lockedReplacementOfR(s)
        yield* s.transaction(
          Effect.gen(function* () {
            yield* apply(s, { type: "task.discarded", payload: { task: T(2) } })
            yield* apply(s, { type: "task.discarded", payload: { task: T(3) } })
            yield* apply(s, {
              type: "requirement.replaced",
              payload: { requirement: R, by: NEW_R },
            })
          }),
        )
        const old = yield* s.requirement(P, R)
        const statuses = [1, 2, 3].map((i) => s.task(P, T(i)))
        const [t1, t2, t3] = yield* Effect.all(statuses)
        const planAfter = yield* failure(
          apply(s, {
            type: "task.planned",
            payload: { task: T(9), requirement: R, version: v(1), spec: specOf(9) },
          }),
        )
        return {
          old: { status: old.status, replacedBy: old.replacedBy },
          replaces: (yield* s.requirement(P, NEW_R)).replaces,
          tasks: [t1?.status, t2?.status, t3?.status],
          claimCleared: t2?.claimedBy === undefined,
          planAfter: planAfter?._tag,
        }
      }),
    )
    expect(result).toEqual({
      old: { status: "replaced", replacedBy: NEW_R },
      replaces: R,
      tasks: ["done", "discarded", "discarded"],
      claimCleared: true,
      planAfter: "InvalidChange",
    })
  })

  test("replace is refused while an unfinished task is left, and by a requirement that does not replace it", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* lockedReplacementOfR(s)
        const unfinished = yield* failure(
          apply(s, { type: "requirement.replaced", payload: { requirement: R, by: NEW_R } }),
        )
        yield* apply(s, { type: "task.discarded", payload: { task: T(1) } })
        const wrongReplacement = yield* failure(
          apply(s, { type: "requirement.replaced", payload: { requirement: NEW_R, by: R } }),
        )
        return { unfinished, wrongReplacement }
      }),
    )
    expect(result.unfinished).toMatchObject({
      _tag: "InvalidChange",
      change: "requirement.replaced",
    })
    expect(result.wrongReplacement).toMatchObject({
      _tag: "InvalidChange",
      change: "requirement.replaced",
    })
  })

  test("a draft cannot be replaced", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, {
          type: "requirement.created",
          payload: { requirement: R, text: "Login" as RequirementText },
        })
        return yield* failure(
          apply(s, {
            type: "requirement.created",
            payload: { requirement: NEW_R, text: "Other" as RequirementText, replaces: R },
          }),
        )
      }),
    )
    expect(result).toMatchObject({ _tag: "InvalidChange", change: "requirement.created" })
  })

  test("cancel is final; a cancelled requirement cannot be cancelled again", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* apply(s, { type: "task.discarded", payload: { task: T(1) } })
        yield* apply(s, { type: "requirement.cancelled", payload: { requirement: R } })
        const status = (yield* s.requirement(P, R)).status
        const again = yield* failure(
          apply(s, { type: "requirement.cancelled", payload: { requirement: R } }),
        )
        return { status, again: again?._tag }
      }),
    )
    expect(result).toEqual({ status: "cancelled", again: "InvalidChange" })
  })

  test("only a draft is discarded; a requirement is renamed at any status", async () => {
    const renamed: Change = {
      type: "requirement.renamed",
      payload: { requirement: R, name: "Sign in" as RequirementName },
    }
    const discarded: Change = { type: "requirement.discarded", payload: { requirement: R } }
    const result = await run((s) =>
      Effect.gen(function* () {
        const unknown = yield* failure(apply(s, renamed))
        yield* plan(s, 1)
        const discardPlanned = yield* failure(apply(s, discarded))
        yield* apply(s, renamed)
        const { name, status } = yield* s.requirement(P, R)
        return { unknown: unknown?._tag, discardPlanned: discardPlanned?._tag, name, status }
      }),
    )
    expect(result).toEqual({
      unknown: "InvalidChange",
      discardPlanned: "InvalidChange",
      name: "Sign in" as RequirementName,
      status: "planned",
    })
  })

  test("a requirement's effort limit is the agent's until the user chooses one, at any status", async () => {
    const upToHigh: Change = {
      type: "requirement.effortLimit.changed",
      payload: { requirement: R, effortLimit: { _tag: "UpTo", effort: "high" } },
    }
    const result = await run((s) =>
      Effect.gen(function* () {
        const unknown = yield* failure(apply(s, upToHigh))
        yield* plan(s, 1)
        const before = (yield* s.requirement(P, R)).effortLimit
        yield* apply(s, upToHigh)
        const { effortLimit, status } = yield* s.requirement(P, R)
        yield* apply(s, { type: "requirement.effortLimit.changed", payload: { requirement: R } })
        const afterAgentsLimitAgain = (yield* s.requirement(P, R)).effortLimit
        return { unknown: unknown?._tag, before, effortLimit, status, afterAgentsLimitAgain }
      }),
    )
    expect(result).toEqual({
      unknown: "InvalidChange",
      before: undefined,
      effortLimit: { _tag: "UpTo", effort: "high" },
      status: "planned",
      afterAgentsLimitAgain: undefined,
    })
  })

  test("a plan that waits for approval has no ready task until the user approves it", async () => {
    const asked: Change = { type: "requirement.plan.approval.asked", payload: { requirement: R } }
    const approved: Change = { type: "requirement.plan.approved", payload: { requirement: R } }
    const result = await run((s) =>
      Effect.gen(function* () {
        const approveTooEarly = yield* failure(apply(s, approved))
        yield* plan(s, 2)
        yield* apply(s, asked)
        const waiting = {
          status: (yield* s.requirement(P, R)).status,
          ready: (yield* s.readyTasks(P)).length,
          askAgain: (yield* failure(apply(s, asked)))?._tag,
        }
        yield* apply(s, approved)
        return {
          approveTooEarly: approveTooEarly?._tag,
          waiting,
          status: (yield* s.requirement(P, R)).status,
          ready: (yield* s.readyTasks(P)).map((t) => t.id),
        }
      }),
    )
    expect(result).toEqual({
      approveTooEarly: "InvalidChange",
      waiting: { status: "waiting_for_approval", ready: 0, askAgain: "InvalidChange" },
      status: "planned",
      ready: [T(1), T(2)],
    })
  })

  test("approval is asked only before any task starts", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* s.claim(P, T(1), "5 minutes")
        const afterClaim = yield* failure(
          apply(s, { type: "requirement.plan.approval.asked", payload: { requirement: R } }),
        )
        yield* apply(s, { type: "task.released", payload: { task: T(1) } })
        const afterAttempt = yield* failure(
          apply(s, { type: "requirement.plan.approval.asked", payload: { requirement: R } }),
        )
        return { afterClaim: afterClaim?._tag, afterAttempt: afterAttempt?._tag }
      }),
    )
    expect(result).toEqual({ afterClaim: "InvalidChange", afterAttempt: "InvalidChange" })
  })

  test("a plan that waits for approval can be cancelled", async () => {
    const cancelled = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* apply(s, { type: "requirement.plan.approval.asked", payload: { requirement: R } })
        yield* apply(s, { type: "task.discarded", payload: { task: T(1) } })
        yield* apply(s, { type: "requirement.cancelled", payload: { requirement: R } })
        return (yield* s.requirement(P, R)).status
      }),
    )
    expect(cancelled).toBe("cancelled")
  })

  test("pr.closed records the close of a discarded task's PR, once; not while in review", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 1)
        yield* putTaskOneInReview(s)
        const inReview = yield* failure(apply(s, { type: "pr.closed", payload: { task: T(1) } }))
        yield* apply(s, { type: "task.discarded", payload: { task: T(1) } })
        yield* apply(s, { type: "pr.closed", payload: { task: T(1) } })
        const task = yield* s.task(P, T(1))
        const again = yield* failure(apply(s, { type: "pr.closed", payload: { task: T(1) } }))
        return {
          inReview: inReview?._tag,
          status: task.status,
          number: task.pr?.number,
          closed: task.pr?.closedAt !== undefined,
          again: again?._tag,
        }
      }),
    )
    expect(result).toEqual({
      inReview: "InvalidChange",
      status: "discarded",
      number: 12,
      closed: true,
      again: "InvalidChange",
    })
  })

  test("task.edge.removed: refused while the task can finish; drops an edge to a discarded one", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 2, [[2, 1]])
        const edgeToOpenTask = {
          type: "task.edge.removed",
          payload: { from: T(2), to: T(1) },
        } as const
        const refused = yield* failure(apply(s, edgeToOpenTask))
        yield* apply(s, { type: "task.discarded", payload: { task: T(1) } })
        yield* apply(s, edgeToOpenTask)
        return { refused: refused?._tag, dependsOn: (yield* s.task(P, T(2))).dependsOn }
      }),
    )
    expect(result).toEqual({ refused: "InvalidChange", dependsOn: [] })
  })

  test("task.edge.removed drops an edge to a failed task", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* plan(s, 2, [[2, 1]])
        yield* s.claim(P, T(1), "10 minutes")
        yield* apply(s, { type: "task.failed", payload: { task: T(1), note: "checks failed" } })
        yield* apply(s, { type: "task.edge.removed", payload: { from: T(2), to: T(1) } })
        return (yield* s.task(P, T(2))).dependsOn
      }),
    )
    expect(result).toEqual([])
  })
})

describe("ProjectStateStoreSqlite: what the GUI watches", () => {
  const created = (requirement: RequirementId): Change => ({
    type: "requirement.created",
    payload: { requirement, text: "Login" as RequirementText },
  })

  test("projectHistory: newest first, one page at a time, no row lost when rows share a time, one project only", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        yield* apply(s, created(R))
        yield* lock(s)
        yield* apply(s, created(NEW_R), Q)
        const pages: Array<HistoryPage> = []
        let before: HistoryPosition | undefined
        do {
          const page = yield* s.projectHistory(P, { before, limit: 1 })
          pages.push(page)
          before = page.nextPageBefore
        } while (before !== undefined)
        const wholeHistory = yield* s.projectHistory(P, { before: undefined, limit: 10 })
        return { pages, wholeHistory }
      }),
    )
    expect(result.pages.flatMap((page) => page.entries.map((h) => h.change.type))).toEqual([
      "requirement.locked",
      "requirement.shaped",
      "requirement.created",
    ])
    expect(result.wholeHistory.entries).toHaveLength(3)
    expect(result.wholeHistory.nextPageBefore).toBeUndefined()
  })

  test("a change goes to DaemonEvents after its commit; a rolled-back transaction sends nothing", async () => {
    const events = await run((s, daemonEvents) =>
      Effect.gen(function* () {
        const watcher = yield* Stream.runCollect(Stream.take(daemonEvents.subscribe, 4)).pipe(
          Effect.forkChild,
        )
        for (let i = 0; i < 10; i++) yield* Effect.yieldNow
        yield* apply(s, created(R))
        yield* lock(s)
        yield* failure(
          s.transaction(
            Effect.gen(function* () {
              yield* apply(s, {
                type: "task.planned",
                payload: { task: T(1), requirement: R, version: v(1), spec },
              })
              yield* apply(s, {
                type: "task.planned",
                payload: { task: T(2), requirement: R, version: v(7), spec },
              })
            }),
          ),
        )
        yield* apply(s, created(NEW_R), Q)
        return yield* Fiber.join(watcher)
      }),
    )
    expect(
      events.map((event) =>
        event._tag === "ProjectChangeApplied" ? [event.project, event.entry.change.type] : event,
      ),
    ).toEqual([
      [P, "requirement.created"],
      [P, "requirement.shaped"],
      [P, "requirement.locked"],
      [Q, "requirement.created"],
    ])
  })
})
