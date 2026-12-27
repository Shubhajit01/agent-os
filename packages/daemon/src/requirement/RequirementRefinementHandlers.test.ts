import { describe, expect, test } from "bun:test"
import {
  NotStructured,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementLocked,
  type RequirementMessage,
  type RequirementMessageText,
  RequirementNotFound,
  RequirementNumber,
  type RequirementText,
  type RequirementVersion,
} from "@agent-os/domain"
import { RequirementRefinementRpcs } from "@agent-os/protocol"
import { DateTime, Effect, Layer, Stream } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { AgentNotFound } from "../agent/index.ts"
import { RequirementRefinement } from "./RequirementRefinement.ts"
import { RequirementRefinementHandlersLive } from "./RequirementRefinementHandlers.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const LOCKED = `req_${ulid(2)}` as RequirementId
const BARE = `req_${ulid(3)}` as RequirementId
const NO_AGENT = `req_${ulid(4)}` as RequirementId
const text = (s: string) => s as RequirementMessageText
const structured = { goal: "Login", acceptanceCriteria: [], constraints: [], outOfScope: [] }

const requirement: Requirement = {
  id: R,
  number: RequirementNumber.make(1),
  version: 1 as RequirementVersion,
  text: "Login" as RequirementText,
  status: "locked",
  structured,
  lockedAt: DateTime.makeUnsafe(0),
}
const message: RequirementMessage = {
  seq: 1,
  role: "user",
  text: text("Add login"),
  at: DateTime.makeUnsafe(0),
}

/** The handlers over a fake use case: R is a draft; the other ids fail. */
const withClient = <A, E>(
  f: (c: RpcClient.FromGroup<typeof RequirementRefinementRpcs>) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* RpcTest.makeClient(RequirementRefinementRpcs))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        RequirementRefinementHandlersLive.pipe(
          Layer.provide(
            Layer.succeed(RequirementRefinement, {
              chat: (_project, id, t) =>
                id === R
                  ? Stream.make(
                      { _tag: "AgentWritingReply", textSoFar: "echo" },
                      {
                        _tag: "ChatTurnFinished",
                        turn: { reply: text(`echo ${t}`), structured },
                      },
                    )
                  : id === NO_AGENT
                    ? Stream.fail(new AgentNotFound({ agent: "default" }))
                    : Stream.fail(new RequirementLocked({ requirement: id, status: "locked" })),
              messages: (_project, id) =>
                id === R
                  ? Effect.succeed([message])
                  : Effect.fail(new RequirementNotFound({ requirement: id })),
              lock: (_project, id) =>
                id === R
                  ? Effect.succeed(requirement)
                  : id === BARE
                    ? Effect.fail(new NotStructured({ requirement: id }))
                    : Effect.fail(new RequirementLocked({ requirement: id, status: "locked" })),
              discardDraft: (_project, id) =>
                id === R
                  ? Effect.succeed({ ...requirement, status: "discarded" })
                  : Effect.fail(new RequirementLocked({ requirement: id, status: "locked" })),
            }),
          ),
        ),
      ),
    ),
  )

describe("RequirementRefinementHandlersLive", () => {
  test("each RPC returns the use case's result as the protocol schema", async () => {
    const result = await withClient((c) =>
      Effect.all({
        turn: Stream.runCollect(
          c["requirement.chatTurn"]({ project: P, requirement: R, text: text("hi") }),
        ),
        messages: c["requirement.messages"]({ project: P, requirement: R }),
        locked: c["requirement.lock"]({ project: P, requirement: R }),
        discarded: c["requirement.discardDraft"]({ project: P, requirement: R }),
      }),
    )
    expect(Array.from(result.turn)).toEqual([
      { _tag: "AgentWritingReply", textSoFar: "echo" },
      { _tag: "ChatTurnFinished", turn: { reply: text("echo hi"), structured } },
    ])
    expect(result.messages).toEqual([message])
    expect(result.locked).toEqual(requirement)
    expect(result.discarded.status).toBe("discarded")
  })

  test("errors are ApiError with code = tag", async () => {
    const result = await withClient((c) =>
      Effect.all([
        Effect.flip(
          Stream.runDrain(
            c["requirement.chatTurn"]({ project: P, requirement: LOCKED, text: text("x") }),
          ),
        ),
        Effect.flip(
          Stream.runDrain(
            c["requirement.chatTurn"]({ project: P, requirement: NO_AGENT, text: text("x") }),
          ),
        ),
        Effect.flip(c["requirement.messages"]({ project: P, requirement: LOCKED })),
        Effect.flip(c["requirement.lock"]({ project: P, requirement: BARE })),
        Effect.flip(c["requirement.discardDraft"]({ project: P, requirement: LOCKED })),
      ]),
    )
    expect(result.map((e) => [e._tag, e.code])).toEqual([
      ["ApiError", "RequirementLocked"],
      ["ApiError", "AgentNotFound"],
      ["ApiError", "RequirementNotFound"],
      ["ApiError", "NotStructured"],
      ["ApiError", "RequirementLocked"],
    ])
  })
})
