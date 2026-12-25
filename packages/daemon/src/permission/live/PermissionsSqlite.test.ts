import { describe, expect, test } from "bun:test"
import type {
  DaemonEvent,
  PermissionRequestId,
  PermissionRuleId,
  ProjectId,
  RequestedToolCall,
  TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Exit, Fiber, Layer, Scope, Stream } from "effect"
import { IdGeneratorLive } from "../../ids/index.ts"
import { ProjectRegistry, ProjectRegistrySqlite } from "../../project/index.ts"
import { DaemonEvents, DaemonEventsPubSub, makeStateDatabaseForTests } from "../../state/index.ts"
import { Permissions } from "../Permissions.ts"
import { PermissionsSqlite } from "./PermissionsSqlite.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const UNKNOWN_PROJECT = `prj_${ulid(8)}` as ProjectId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId

const npm: RequestedToolCall = {
  toolKind: "fetch",
  title: "Fetch npm",
  subject: "https://registry.npmjs.org/effect",
}

const run = <A, E>(body: Effect.Effect<A, E, Permissions | ProjectRegistry | DaemonEvents>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* (yield* ProjectRegistry).save({
        id: P,
        repo: "/work/p",
        name: "p",
        createdAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
        forge: { provider: "gitea", url: "http://forge", owner: "me", name: "p", branch: "main" },
      })
      return yield* body
    }).pipe(
      Effect.provide(
        PermissionsSqlite.pipe(
          Layer.provideMerge(ProjectRegistrySqlite),
          Layer.provideMerge(Layer.mergeAll(DaemonEventsPubSub, IdGeneratorLive)),
          Layer.provide(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

/** An answerer for attempt 1 of `task`, in its own scope, and the way to end that attempt. */
const openAttempt = (task: TaskId) =>
  Effect.gen(function* () {
    const permissions = yield* Permissions
    const scope = yield* Scope.make()
    const answer = yield* permissions
      .answererForAttempt({ project: P, task, attempt: 1 })
      .pipe(Scope.provide(scope))
    return { answer, endAttempt: Scope.close(scope, Exit.void) }
  })

/** Waits until the project has `count` waiting requests, then gives their ids. */
const waitingRequestIds = (count: number) =>
  Effect.gen(function* () {
    const permissions = yield* Permissions
    for (;;) {
      const { waitingRequests } = yield* permissions.overview(P)
      if (waitingRequests.length === count) return waitingRequests.map((request) => request.id)
      yield* Effect.sleep("1 millis")
    }
  })

describe("PermissionsSqlite", () => {
  test("worktree work needs no question; network access waits for the user", async () => {
    const result = await run(
      Effect.gen(function* () {
        const { answer } = yield* openAttempt(T(1))
        const edit = yield* answer({ toolKind: "edit", title: "Edit", subject: "src/a.ts" })
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        const permissions = yield* Permissions
        const overview = yield* permissions.overview(P)
        yield* permissions.answer(id as PermissionRequestId, "AllowOnce")
        return { edit, network: yield* Fiber.join(asking), overview }
      }),
    )
    expect(result.edit._tag).toBe("Allowed")
    expect(result.network._tag).toBe("Allowed")
    expect(result.overview.autonomy).toBe("Balanced")
    expect(result.overview.waitingRequests.map((r) => [r.task, r.attempt, r.toolCall])).toEqual([
      [T(1), 1, npm],
    ])
    expect(result.overview.rules).toEqual([])
  })

  test("Allow always saves a rule, so the next same call needs no question", async () => {
    const result = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const { answer } = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* permissions.answer(id as PermissionRequestId, "AllowAlways")
        yield* Fiber.join(asking)
        const second = yield* (yield* openAttempt(T(2))).answer(npm)
        return { second, rules: (yield* permissions.overview(P)).rules }
      }),
    )
    expect(result.second._tag).toBe("Allowed")
    expect(result.rules.map((r) => [r.verdict, r.toolKind, r.subjectPattern, r.scope])).toEqual([
      ["allow", "fetch", npm.subject, { _tag: "WholeProject" }],
    ])
  })

  test("the same rule given twice is saved once, so one revoke removes it", async () => {
    const rules = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const first = yield* Effect.forkChild((yield* openAttempt(T(1))).answer(npm))
        const second = yield* Effect.forkChild((yield* openAttempt(T(2))).answer(npm))
        const ids = yield* waitingRequestIds(2)
        for (const id of ids) yield* permissions.answer(id as PermissionRequestId, "AllowAlways")
        yield* Fiber.join(first)
        yield* Fiber.join(second)
        return (yield* permissions.overview(P)).rules
      }),
    )
    expect(rules.length).toBe(1)
  })

  test("Allow for this task does not reach another task; Deny always denies at once", async () => {
    const result = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const first = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(first.answer(npm))
        const [forTask] = yield* waitingRequestIds(1)
        yield* permissions.answer(forTask as PermissionRequestId, "AllowForTask")
        yield* Fiber.join(asking)
        const sameTaskAgain = yield* first.answer(npm)

        const other = yield* openAttempt(T(2))
        const otherAsking = yield* Effect.forkChild(other.answer(npm))
        const [denied] = yield* waitingRequestIds(1)
        yield* permissions.answer(denied as PermissionRequestId, "DenyAlways")
        return {
          sameTaskAgain,
          otherTask: yield* Fiber.join(otherAsking),
          afterDeny: yield* other.answer(npm),
          sameTaskAfterDeny: yield* first.answer(npm),
        }
      }),
    )
    expect(result.sameTaskAgain._tag).toBe("Allowed")
    expect(result.otherTask._tag).toBe("Denied")
    expect(result.afterDeny._tag).toBe("Denied")
    expect(result.sameTaskAfterDeny._tag).toBe("Denied")
  })

  test("an attempt that ends denies its waiting call, and a late answer is refused", async () => {
    const result = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const { answer, endAttempt } = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* endAttempt
        const verdict = yield* Fiber.join(asking)
        const lateAnswer = yield* Effect.flip(
          permissions.answer(id as PermissionRequestId, "AllowOnce"),
        )
        return { verdict, lateAnswer, waiting: (yield* permissions.overview(P)).waitingRequests }
      }),
    )
    expect(result.verdict._tag).toBe("Denied")
    expect(result.lateAnswer._tag).toBe("PermissionRequestNotWaiting")
    expect(result.waiting).toEqual([])
  })

  test("a watching GUI hears when a rule is saved or revoked and when the level changes", async () => {
    const events = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const seen: Array<DaemonEvent> = []
        const watching = yield* Stream.runForEach((yield* DaemonEvents).subscribe, (event) =>
          Effect.sync(() => void seen.push(event)),
        ).pipe(Effect.forkChild)
        yield* Effect.yieldNow
        const asking = yield* Effect.forkChild((yield* openAttempt(T(1))).answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* permissions.answer(id as PermissionRequestId, "AllowAlways")
        yield* Fiber.join(asking)
        const [rule] = (yield* permissions.overview(P)).rules
        yield* permissions.revoke(rule?.id as PermissionRuleId)
        yield* permissions.setAutonomy(P, "Careful")
        yield* Effect.sleep("5 millis")
        yield* Fiber.interrupt(watching)
        return seen.filter((event) => event._tag === "PermissionSettingsChanged")
      }),
    )
    expect(events).toEqual([
      { _tag: "PermissionSettingsChanged", project: P },
      { _tag: "PermissionSettingsChanged", project: P },
      { _tag: "PermissionSettingsChanged", project: P },
    ])
  })

  test("a watching GUI hears when a request starts to wait and when it is answered", async () => {
    const events = await run(
      Effect.gen(function* () {
        const seen: Array<DaemonEvent> = []
        const watching = yield* Stream.runForEach((yield* DaemonEvents).subscribe, (event) =>
          Effect.sync(() => void seen.push(event)),
        ).pipe(Effect.forkChild)
        yield* Effect.yieldNow
        const { answer } = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* (yield* Permissions).answer(id as PermissionRequestId, "DenyOnce")
        yield* Fiber.join(asking)
        yield* Effect.sleep("5 millis")
        yield* Fiber.interrupt(watching)
        return seen
      }),
    )
    expect(events).toEqual([
      { _tag: "PermissionRequestsChanged", project: P },
      { _tag: "PermissionRequestsChanged", project: P },
    ])
  })

  test("Hands-off allows network access with no question", async () => {
    const verdict = await run(
      Effect.gen(function* () {
        yield* (yield* Permissions).setAutonomy(P, "HandsOff")
        return yield* (yield* openAttempt(T(1))).answer(npm)
      }),
    )
    expect(verdict._tag).toBe("Allowed")
  })

  test("revoke removes a rule; an unknown rule or project is an error", async () => {
    const result = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const { answer } = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* permissions.answer(id as PermissionRequestId, "AllowAlways")
        yield* Fiber.join(asking)
        const [rule] = (yield* permissions.overview(P)).rules
        yield* permissions.revoke(rule?.id as PermissionRuleId)
        return {
          rulesAfter: (yield* permissions.overview(P)).rules,
          revokeAgain: yield* Effect.flip(permissions.revoke(rule?.id as PermissionRuleId)),
          unknownProject: yield* Effect.flip(permissions.setAutonomy(UNKNOWN_PROJECT, "Careful")),
        }
      }),
    )
    expect(result.rulesAfter).toEqual([])
    expect(result.revokeAgain._tag).toBe("PermissionRuleNotFound")
    expect(result.unknownProject._tag).toBe("ProjectNotFound")
  })

  test("forgetting the project removes its rules and its level", async () => {
    const result = await run(
      Effect.gen(function* () {
        const permissions = yield* Permissions
        const registry = yield* ProjectRegistry
        yield* permissions.setAutonomy(P, "Careful")
        const { answer } = yield* openAttempt(T(1))
        const asking = yield* Effect.forkChild(answer(npm))
        const [id] = yield* waitingRequestIds(1)
        yield* permissions.answer(id as PermissionRequestId, "AllowAlways")
        yield* Fiber.join(asking)
        yield* registry.forget(P)
        yield* registry.save({
          id: P,
          repo: "/work/p",
          name: "p",
          createdAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
          forge: { provider: "gitea", url: "http://forge", owner: "me", name: "p", branch: "main" },
        })
        return yield* permissions.overview(P)
      }),
    )
    expect(result.autonomy).toBe("Balanced")
    expect(result.rules).toEqual([])
  })
})
