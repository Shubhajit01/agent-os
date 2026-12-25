import { describe, expect, test } from "bun:test"
import {
  InvalidPlan,
  PlanInProgress,
  PlanNotWaitingForApproval,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementNotLocked,
  type RequirementVersion,
  type Task,
  type TaskId,
} from "@agent-os/domain"
import { PlanningRpcs } from "@agent-os/protocol"
import { Effect, Layer } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { Scheduler } from "../execution/index.ts"
import { Planning } from "./Planning.ts"
import { PlanningHandlersLive } from "./PlanningHandlers.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const DRAFT = `req_${ulid(2)}` as RequirementId
const BAD = `req_${ulid(3)}` as RequirementId
const BUSY = `req_${ulid(4)}` as RequirementId

const task: Task = {
  id: `tsk_${ulid(1)}` as TaskId,
  requirementId: R,
  requirementVersion: 1 as RequirementVersion,
  dependsOn: [],
  spec: {
    title: "Do it",
    instructions: "",
    acceptanceCriteria: [],
    provides: [],
    needs: [],
    uses: [],
    alters: [],
    writes: [],
  },
  status: "planned",
  attempts: 0,
  reworkRounds: 0,
}

const requirement = {
  id: R,
  version: 1 as RequirementVersion,
  text: "Do it",
  status: "planned",
} as Requirement

/** The projects that the handlers woke the scheduler for. */
const woken: Array<ProjectId> = []

/** The handlers over a fake use case: R plans; the other ids fail. */
const withClient = <A, E>(
  f: (c: RpcClient.FromGroup<typeof PlanningRpcs>) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* RpcTest.makeClient(PlanningRpcs))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        PlanningHandlersLive.pipe(
          Layer.provide(
            Layer.succeed(Planning, {
              planRequirement: (_project, id) =>
                id === R
                  ? Effect.succeed([task])
                  : id === DRAFT
                    ? Effect.fail(new RequirementNotLocked({ requirement: id, status: "draft" }))
                    : id === BUSY
                      ? Effect.fail(new PlanInProgress({ project: P }))
                      : Effect.fail(new InvalidPlan({ reason: "cycle between t1, t2" })),
              approvePlan: (_project, id) =>
                id === R
                  ? Effect.succeed(requirement)
                  : Effect.fail(
                      new PlanNotWaitingForApproval({ requirement: id, status: "planned" }),
                    ),
              tasks: () => Effect.succeed([task]),
            }),
          ),
          Layer.provide(
            Layer.succeed(Scheduler, {
              wake: (project) => Effect.sync(() => void woken.push(project)),
              pause: () => Effect.die("unused"),
              resume: () => Effect.die("unused"),
              status: () => Effect.die("unused"),
              claimAndStartReadyTasks: () => Effect.die("unused"),
            }),
          ),
        ),
      ),
    ),
  )

describe("PlanningHandlersLive", () => {
  test("each RPC returns the use case's result as the protocol schema", async () => {
    const result = await withClient((c) =>
      Effect.all({
        planned: c["requirement.plan"]({ project: P, requirement: R }),
        listed: c["task.list"]({ project: P }),
        approved: c["requirement.approvePlan"]({ project: P, requirement: R }),
      }),
    )
    expect(result.planned).toEqual([task])
    expect(result.listed).toEqual([task])
    expect(result.approved).toEqual(requirement)
    expect(woken).toEqual([P, P])
  })

  test("errors are ApiError with code = tag", async () => {
    const result = await withClient((c) =>
      Effect.all([
        Effect.flip(c["requirement.plan"]({ project: P, requirement: DRAFT })),
        Effect.flip(c["requirement.plan"]({ project: P, requirement: BUSY })),
        Effect.flip(c["requirement.plan"]({ project: P, requirement: BAD })),
        Effect.flip(c["requirement.approvePlan"]({ project: P, requirement: DRAFT })),
      ]),
    )
    expect(result.map((e) => [e._tag, e.code])).toEqual([
      ["ApiError", "RequirementNotLocked"],
      ["ApiError", "PlanInProgress"],
      ["ApiError", "InvalidPlan"],
      ["ApiError", "PlanNotWaitingForApproval"],
    ])
  })
})
