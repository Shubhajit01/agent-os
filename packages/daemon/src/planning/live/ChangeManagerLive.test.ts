import { describe, expect, test } from "bun:test"
import type {
  Actor,
  Change,
  Contract,
  DeviceId,
  ProjectId,
  RepoPath,
  RequirementId,
  RequirementText,
  RequirementVersion,
  TaskId,
} from "@agent-os/domain"
import { ProjectNotFound } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer, Option } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"
import { ChangeManagerLive } from "./ChangeManagerLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const me: Actor = { kind: "daemon", id: DEVICE }
const LOGIN = `req_${ulid(1)}` as RequirementId
const BILLING = `req_${ulid(2)}` as RequirementId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId

const run = <A, E>(body: Effect.Effect<A, E, ChangeManager | ProjectStateStore>) =>
  body.pipe(
    Effect.provide(
      ChangeManagerLive.pipe(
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
          Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "test", createdAt: new Date(0) }),
        ]),
        Layer.provide(makeStateDatabaseForTests()),
        Layer.provide(BunServices.layer),
      ),
    ),
    Effect.runPromise,
  )

const apply = (change: Change) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    yield* state.applyChange(P, change, me)
  })

const lockedRequirement = (id: RequirementId, text: string) =>
  Effect.gen(function* () {
    yield* apply({
      type: "requirement.created",
      payload: { requirement: id, text: text as RequirementText },
    })
    yield* apply({
      type: "requirement.shaped",
      payload: {
        requirement: id,
        structured: { goal: text, acceptanceCriteria: [], constraints: [], outOfScope: [] },
      },
    })
    yield* apply({ type: "requirement.locked", payload: { requirement: id } })
  })

const planTask = (
  task: TaskId,
  requirement: RequirementId,
  facts: { readonly provides?: Array<string>; readonly needs?: Array<string> } = {},
) =>
  apply({
    type: "task.planned",
    payload: {
      task,
      requirement,
      version: 1 as RequirementVersion,
      spec: {
        title: task,
        instructions: "",
        acceptanceCriteria: [],
        provides: (facts.provides ?? []) as Array<Contract>,
        needs: (facts.needs ?? []) as Array<Contract>,
        uses: [],
        alters: [],
        writes: [`src/${task}.ts` as RepoPath],
      },
    },
  })

/** LOGIN: task 1 done, task 2 provides rpc:auth; BILLING: task 3 needs rpc:auth from task 2. */
const loginAndBillingThatNeedsIt = Effect.gen(function* () {
  const state = yield* ProjectStateStore
  yield* lockedRequirement(LOGIN, "Login")
  yield* planTask(T(1), LOGIN)
  yield* planTask(T(2), LOGIN, { provides: ["rpc:auth"] })
  yield* state.claim(P, T(1), "10 minutes")
  yield* apply({
    type: "task.done",
    payload: { task: T(1), result: { kind: "no-change", note: "there" } },
  })
  yield* lockedRequirement(BILLING, "Billing")
  yield* planTask(T(3), BILLING, { needs: ["rpc:auth"] })
  yield* apply({ type: "task.edge.added", payload: { from: T(3), to: T(2) } })
})

describe("ChangeManagerLive", () => {
  test("startChange: a draft that replaces the old one; a draft or unknown one cannot be replaced", async () => {
    const result = await run(
      Effect.gen(function* () {
        const changes = yield* ChangeManager
        yield* lockedRequirement(LOGIN, "Login")
        const change = yield* changes.startChange(P, LOGIN, "Login by link" as RequirementText, {
          effortLimit: { _tag: "UpTo", effort: "high" },
        })
        const ofDraft = yield* Effect.flip(
          changes.startChange(P, change.id, "Again" as RequirementText),
        )
        const unknown = yield* Effect.flip(
          changes.startChange(P, BILLING, "Again" as RequirementText),
        )
        return { change, ofDraft, unknown: unknown._tag }
      }),
    )
    expect(result.change).toMatchObject({
      status: "draft",
      replaces: LOGIN,
      effortLimit: { _tag: "UpTo", effort: "high" },
    })
    expect(result.ofDraft).toMatchObject({ _tag: "RequirementCannotBeReplaced", status: "draft" })
    expect(result.unknown).toBe("RequirementNotFound")
  })

  test("cancel: refused while another requirement waits for its work; then discards and cancels", async () => {
    const result = await run(
      Effect.gen(function* () {
        const changes = yield* ChangeManager
        const state = yield* ProjectStateStore
        yield* loginAndBillingThatNeedsIt
        const refused = yield* Effect.flip(changes.cancel(P, LOGIN))
        const billing = yield* changes.cancel(P, BILLING)
        const login = yield* changes.cancel(P, LOGIN)
        const statuses = yield* Effect.forEach([1, 2, 3], (n) =>
          Effect.map(state.task(P, T(n)), (t) => t.status),
        )
        return {
          refused,
          billing,
          login,
          statuses,
          status: (yield* state.requirement(P, LOGIN)).status,
        }
      }),
    )
    expect(result.refused).toMatchObject({ _tag: "RequirementHasDependents", dependents: [T(3)] })
    expect(result.billing).toEqual({ discarded: [T(3)] })
    expect(result.login).toEqual({ discarded: [T(2)] })
    expect(result.statuses).toEqual(["done", "discarded", "discarded"])
    expect(result.status).toBe("cancelled")
  })

  test("replacementContext: none for a plain requirement; built tasks and contracts to provide again", async () => {
    const result = await run(
      Effect.gen(function* () {
        const changes = yield* ChangeManager
        const state = yield* ProjectStateStore
        yield* loginAndBillingThatNeedsIt
        const plain = yield* changes.replacementContext(P, yield* state.requirement(P, BILLING))
        const change = yield* changes.startChange(P, LOGIN, "Login by link" as RequirementText)
        yield* apply({
          type: "requirement.shaped",
          payload: {
            requirement: change.id,
            structured: { goal: "link", acceptanceCriteria: [], constraints: [], outOfScope: [] },
          },
        })
        const discarded = yield* state.transaction(
          Effect.gen(function* () {
            yield* apply({ type: "requirement.locked", payload: { requirement: change.id } })
            return yield* changes.discardWorkOfReplacedRequirement(
              P,
              yield* state.requirement(P, change.id),
            )
          }),
        )
        const context = yield* changes.replacementContext(P, yield* state.requirement(P, change.id))
        return { plain: Option.isNone(plain), discarded, context: Option.getOrThrow(context) }
      }),
    )
    expect(result.plain).toBe(true)
    expect(result.discarded).toEqual({ discarded: [T(2)] })
    expect(result.context.replaced).toMatchObject({ id: LOGIN, status: "replaced" })
    expect(result.context.builtTasks.map((t) => t.id)).toEqual([T(1)])
    expect(result.context.contractsToProvideAgain).toEqual([
      { contract: "rpc:auth" as Contract, neededBy: [T(3)] },
    ])
  })
})
