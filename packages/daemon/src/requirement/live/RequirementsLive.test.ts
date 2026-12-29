import { describe, expect, test } from "bun:test"
import {
  type DeviceId,
  type DiscussionAnswer,
  type DiscussionId,
  type ProjectId,
  ProjectNotFound,
  type RepoPath,
  type RequirementId,
  type RequirementName,
  type RequirementText,
  type RequirementVersion,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { Discussions } from "../Discussions.ts"
import { Requirements } from "../Requirements.ts"
import { DiscussionsLive } from "./DiscussionsLive.ts"
import { RequirementsLive } from "./RequirementsLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const UNKNOWN = `prj_${ulid(2)}` as ProjectId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId
const D = (n: number) => `dsc_${ulid(n)}` as DiscussionId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const me = { kind: "daemon", id: DEVICE } as const
const text = (s: string) => s as RequirementText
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

/** The use cases on the real Core state (in-memory SQLite); P is the only project. */
const run = <A, E>(body: Effect.Effect<A, E, Requirements | Discussions | ProjectStateStore>) =>
  Effect.runPromise(
    body.pipe(
      Effect.provide(
        Layer.mergeAll(RequirementsLive, DiscussionsLive).pipe(
          Layer.provideMerge(ProjectStateStoreSqlite),
          Layer.provide([
            Layer.mock(Projects)({
              get: (id) =>
                id === P
                  ? Effect.succeed({
                      id,
                      name: "app",
                      path: "/work/app",
                      forge: undefined,
                      status: "ok",
                    })
                  : Effect.fail(new ProjectNotFound({ project: id })),
            }),
            IdGeneratorSeeded(1),
            Layer.succeed(DeviceIdentity, {
              deviceId: DEVICE,
              name: "test",
              createdAt: new Date(0),
            }),
          ]),
          Layer.provide(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

describe("RequirementsLive (flows 5a, 5b)", () => {
  test("add: version 1, draft; list shows it, oldest first", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const a = yield* r.add(P, text("Login"))
        const b = yield* r.add(P, text("Logout"))
        return { a, list: yield* r.list(P), ids: [a.id, b.id] }
      }),
    )
    expect(result.a).toMatchObject({ version: 1, text: "Login", status: "draft" })
    expect(result.a.id).toStartWith("req_")
    expect(result.list.map((r) => r.id)).toEqual(result.ids)
  })

  test("changeName: only the name changes, and the last one wins; an unknown requirement: RequirementNotFound", async () => {
    const name = (s: string) => s as RequirementName
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const added = yield* r.add(P, text("Login"))
        const renamed = yield* r.changeName(P, added.id, name("Sign in"))
        yield* r.changeName(P, added.id, name("Sign in by email"))
        const missing = `req_${ulid(7)}` as RequirementId
        return {
          added,
          renamed,
          list: yield* r.list(P),
          error: yield* Effect.flip(r.changeName(P, missing, name("x"))),
        }
      }),
    )
    expect(result.renamed).toEqual({ ...result.added, name: name("Sign in") })
    expect(result.list).toEqual([{ ...result.added, name: name("Sign in by email") }])
    expect(result.error).toMatchObject({ _tag: "RequirementNotFound" })
  })

  test("add with an effort limit: the new draft has that limit in the same write", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const added = yield* r.add(P, text("Login"), { effortLimit: { _tag: "NoLimit" } })
        return { added, list: yield* r.list(P) }
      }),
    )
    expect(result.added.effortLimit).toEqual({ _tag: "NoLimit" })
    expect(result.list).toEqual([result.added])
  })

  test("the model of a requirement: chosen at add, changed, then the agent's setting again", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const added = yield* r.add(P, text("Login"), {
          modelChoice: { _tag: "OneModel", model: "opus" },
        })
        const changed = yield* r.changeModelChoice(P, added.id, { _tag: "Auto" })
        const agentsAgain = yield* r.changeModelChoice(P, added.id, undefined)
        return { added, changed, agentsAgain }
      }),
    )
    expect(result.added.modelChoice).toEqual({ _tag: "OneModel", model: "opus" })
    expect(result.changed.modelChoice).toEqual({ _tag: "Auto" })
    expect(result.agentsAgain.modelChoice).toBeUndefined()
  })

  test("add to an unknown project: ProjectNotFound, nothing written", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const error = yield* Effect.flip(r.add(UNKNOWN, text("Login")))
        return { error, list: yield* r.list(UNKNOWN) }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "ProjectNotFound", project: UNKNOWN })
    expect(result.list).toEqual([])
  })

  test("get: open questions and current tasks of this requirement only, with progress", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const state = yield* ProjectStateStore
        const req = yield* r.add(P, text("Login"))
        const other = yield* r.add(P, text("Other"))
        const v = 1 as RequirementVersion
        for (const requirement of [req.id, other.id]) {
          yield* state.applyChange(
            P,
            {
              type: "requirement.shaped",
              payload: {
                requirement,
                structured: { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] },
              },
            },
            me,
          )
          yield* state.applyChange(P, { type: "requirement.locked", payload: { requirement } }, me)
        }
        for (const [n, requirement] of [
          [1, req.id],
          [2, req.id],
          [3, other.id],
        ] as const) {
          yield* state.applyChange(
            P,
            { type: "task.planned", payload: { task: T(n), requirement, version: v, spec } },
            me,
          )
        }
        yield* state.claim(P, T(1), "10 minutes")
        yield* state.applyChange(
          P,
          {
            type: "task.done",
            payload: { task: T(1), result: { kind: "no-change", note: "there" } },
          },
          me,
        )
        for (const [n, requirement] of [
          [1, req.id],
          [2, other.id],
        ] as const) {
          yield* state.applyChange(
            P,
            {
              type: "discussion.opened",
              payload: { discussion: D(n), requirement, question: "Which?", blocks: [] },
            },
            me,
          )
        }
        return yield* r.get(P, req.id)
      }),
    )
    expect(result.requirement).toMatchObject({ text: "Login", status: "blocked" })
    expect(result.tasks.map((t) => t.id)).toEqual([T(1), T(2)])
    expect(result.openDiscussions.map((d) => d.id)).toEqual([D(1)])
    expect(result.progress).toEqual({ done: 1, total: 2 })
  })

  test("get an unknown requirement: RequirementNotFound", async () => {
    const missing = `req_${ulid(7)}` as RequirementId
    const error = await run(Effect.flip(Effect.flatMap(Requirements, (r) => r.get(P, missing))))
    expect(error).toMatchObject({ _tag: "RequirementNotFound", requirement: missing })
  })
})

describe("DiscussionsLive (flow 5c)", () => {
  test("answer resolves the question; the requirement leaves blocked; a second answer is DiscussionNotFound", async () => {
    const result = await run(
      Effect.gen(function* () {
        const r = yield* Requirements
        const q = yield* Discussions
        const state = yield* ProjectStateStore
        const req = yield* r.add(P, text("Login"))
        yield* state.applyChange(
          P,
          {
            type: "discussion.opened",
            payload: { discussion: D(1), requirement: req.id, question: "Which?", blocks: [] },
          },
          me,
        )
        const open = (yield* q.listOpen(P)).map((d) => d.id)
        const blocked = (yield* r.get(P, req.id)).requirement.status
        const answered = yield* q.answer(P, D(1), "Magic links" as DiscussionAnswer)
        const again = yield* Effect.flip(q.answer(P, D(1), "Again" as DiscussionAnswer))
        return {
          open,
          blocked,
          answered,
          again,
          left: yield* q.listOpen(P),
          status: (yield* r.get(P, req.id)).requirement.status,
        }
      }),
    )
    expect(result.open).toEqual([D(1)])
    expect(result.blocked).toBe("blocked")
    expect(result.answered).toMatchObject({ id: D(1), status: "resolved", answer: "Magic links" })
    expect(result.again).toMatchObject({ _tag: "DiscussionNotFound", discussion: D(1) })
    expect(result.left).toEqual([])
    expect(result.status).toBe("draft")
  })
})
