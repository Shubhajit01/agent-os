import { describe, expect, test } from "bun:test"
import {
  type Discussion,
  type DiscussionAnswer,
  type DiscussionId,
  DiscussionNotFound,
  type ProjectId,
  ProjectNotFound,
  type Requirement,
  RequirementHasDependents,
  type RequirementId,
  type RequirementName,
  RequirementNotFound,
  RequirementNumber,
  type RequirementText,
  type RequirementVersion,
  type TaskId,
} from "@agent-os/domain"
import { RequirementRpcs } from "@agent-os/protocol"
import { Effect, Layer } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { ChangeManager } from "../planning/index.ts"
import { Discussions } from "./Discussions.ts"
import { RequirementHandlersLive } from "./RequirementHandlers.ts"
import { Requirements } from "./Requirements.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const D = `dsc_${ulid(1)}` as DiscussionId
const T = `tsk_${ulid(1)}` as TaskId

const requirement: Requirement = {
  id: R,
  number: RequirementNumber.make(1),
  version: 1 as RequirementVersion,
  text: "Login" as RequirementText,
  status: "draft",
}
const discussion: Discussion = {
  id: D,
  requirementId: R,
  question: "Which?",
  blocks: [],
  status: "open",
}

/** The handlers over fake use cases: P has one requirement R and one open question D. */
const withClient = <A, E>(
  f: (c: RpcClient.FromGroup<typeof RequirementRpcs>) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* RpcTest.makeClient(RequirementRpcs))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        RequirementHandlersLive.pipe(
          Layer.provide([
            Layer.succeed(Requirements, {
              add: (project, text) =>
                project === P
                  ? Effect.succeed({ ...requirement, text })
                  : Effect.fail(new ProjectNotFound({ project })),
              changeName: (_project, id, name) =>
                id === R
                  ? Effect.succeed({ ...requirement, name })
                  : Effect.fail(new RequirementNotFound({ requirement: id })),
              changeEffortLimit: (_project, id, effortLimit) =>
                id === R
                  ? Effect.succeed(
                      effortLimit === undefined ? requirement : { ...requirement, effortLimit },
                    )
                  : Effect.fail(new RequirementNotFound({ requirement: id })),
              changeModelChoice: (_project, id, modelChoice) =>
                id === R
                  ? Effect.succeed(
                      modelChoice === undefined ? requirement : { ...requirement, modelChoice },
                    )
                  : Effect.fail(new RequirementNotFound({ requirement: id })),
              list: () => Effect.succeed([requirement]),
              get: (_project, id) =>
                id === R
                  ? Effect.succeed({
                      requirement,
                      openDiscussions: [discussion],
                      tasks: [],
                      progress: { done: 0, total: 0 },
                    })
                  : Effect.fail(new RequirementNotFound({ requirement: id })),
            }),
            Layer.mock(ChangeManager)({
              startChange: (_project, old, text) =>
                Effect.succeed({
                  ...requirement,
                  id: `req_${ulid(3)}` as RequirementId,
                  text,
                  replaces: old,
                }),
              cancel: (_project, id) =>
                id === R
                  ? Effect.succeed({ discarded: [T] })
                  : Effect.fail(new RequirementHasDependents({ requirement: id, dependents: [T] })),
            }),
            Layer.succeed(Discussions, {
              listOpen: () => Effect.succeed([discussion]),
              answer: (_project, id, answer) =>
                id === D
                  ? Effect.succeed({ ...discussion, status: "resolved" as const, answer })
                  : Effect.fail(new DiscussionNotFound({ discussion: id })),
            }),
          ]),
        ),
      ),
    ),
  )

describe("RequirementHandlersLive", () => {
  test("each RPC returns the use case's result as the protocol schema", async () => {
    const result = await withClient((c) =>
      Effect.all({
        added: c["requirement.add"]({ project: P, text: "Logout" as RequirementText }),
        changed: c["requirement.change"]({
          project: P,
          requirement: R,
          text: "Login by link" as RequirementText,
        }),
        cancelled: c["requirement.cancel"]({ project: P, requirement: R }),
        renamed: c["requirement.rename"]({
          project: P,
          requirement: R,
          name: "Sign in" as RequirementName,
        }),
        effortLimitChanged: c["requirement.changeEffortLimit"]({
          project: P,
          requirement: R,
          effortLimit: { _tag: "UpTo", effort: "high" },
        }),
        modelChoiceChanged: c["requirement.changeModelChoice"]({
          project: P,
          requirement: R,
          modelChoice: { _tag: "Auto" },
        }),
        list: c["requirement.list"]({ project: P }),
        detail: c["requirement.get"]({ project: P, requirement: R }),
        open: c["discussion.list"]({ project: P }),
        answered: c["discussion.answer"]({
          project: P,
          discussion: D,
          answer: "Magic links" as DiscussionAnswer,
        }),
      }),
    )
    expect(result.added).toMatchObject({ id: R, text: "Logout" })
    expect(result.changed).toMatchObject({ replaces: R, text: "Login by link" })
    expect(result.cancelled).toEqual({ discarded: [T] })
    expect(result.renamed).toEqual({ ...requirement, name: "Sign in" as RequirementName })
    expect(result.modelChoiceChanged).toEqual({ ...requirement, modelChoice: { _tag: "Auto" } })
    expect(result.effortLimitChanged).toEqual({
      ...requirement,
      effortLimit: { _tag: "UpTo", effort: "high" },
    })
    expect(result.list).toEqual([requirement])
    expect(result.detail.openDiscussions).toEqual([discussion])
    expect(result.open).toEqual([discussion])
    expect(result.answered).toMatchObject({ status: "resolved", answer: "Magic links" })
  })

  test("errors are ApiError with code = tag", async () => {
    const other = `prj_${ulid(2)}` as ProjectId
    const result = await withClient((c) =>
      Effect.all({
        project: Effect.flip(
          c["requirement.add"]({ project: other, text: "x" as RequirementText }),
        ),
        requirement: Effect.flip(
          c["requirement.get"]({ project: P, requirement: `req_${ulid(2)}` as RequirementId }),
        ),
        dependents: Effect.flip(
          c["requirement.cancel"]({ project: P, requirement: `req_${ulid(2)}` as RequirementId }),
        ),
        discussion: Effect.flip(
          c["discussion.answer"]({
            project: P,
            discussion: `dsc_${ulid(2)}` as DiscussionId,
            answer: "x" as DiscussionAnswer,
          }),
        ),
      }),
    )
    expect(result.project).toMatchObject({ _tag: "ApiError", code: "ProjectNotFound" })
    expect(result.requirement).toMatchObject({ _tag: "ApiError", code: "RequirementNotFound" })
    expect(result.dependents).toMatchObject({ _tag: "ApiError", code: "RequirementHasDependents" })
    expect(result.discussion).toMatchObject({ _tag: "ApiError", code: "DiscussionNotFound" })
  })
})
