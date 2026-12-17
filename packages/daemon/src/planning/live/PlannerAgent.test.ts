import { describe, expect, test } from "bun:test"
import type {
  AgentAccess,
  AgentLaunch,
  AgentUpdate,
  PlanTaskKey,
  Requirement,
  RequirementId,
  RequirementText,
  RequirementVersion,
  StopReason,
} from "@agent-os/domain"
import { Effect, Exit, Layer, Stream } from "effect"
import fc from "fast-check"
import { AgentRuntime, jsonSchemaOf } from "../../agent/index.ts"
import { Planner } from "../Planner.ts"
import { PlanAnswer, PlannerAgent, planDraftProblem } from "./PlannerAgent.ts"

const launch: AgentLaunch = { _tag: "Acp", command: "fake-agent", args: [] }
const requirement: Requirement = {
  id: `req_01JF${"0".repeat(21)}1` as RequirementId,
  version: 1 as RequirementVersion,
  text: "Add login" as RequirementText,
  status: "locked",
  structured: {
    goal: "Users log in with an email magic link",
    acceptanceCriteria: ["A link logs the user in"],
    constraints: [],
    outOfScope: ["Passwords"],
  },
}
const task = (key: string, dependsOn: ReadonlyArray<string> = []) => ({
  key: key as PlanTaskKey,
  title: `Task ${key}`,
  instructions: "Do it",
  acceptanceCriteria: ["Done"],
  dependsOn: dependsOn as ReadonlyArray<PlanTaskKey>,
})

interface Seen {
  opens: Array<{ cwd: string; access: AgentAccess }>
  prompts: Array<{ text: string; outputSchema: unknown }>
  closed: number
}

/** A fake agent whose one turn ends with `result` and `stopReason`. */
const plan = (result: string | undefined, stopReason: StopReason = "end_turn") => {
  const seen: Seen = { opens: [], prompts: [], closed: 0 }
  const runtime = Layer.succeed(AgentRuntime, {
    handshake: () => Effect.die("not used"),
    open: (input) =>
      Effect.gen(function* () {
        seen.opens.push({ cwd: input.cwd, access: input.access })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            seen.closed++
          }),
        )
        return {
          sessionId: "s1",
          prompt: (text, options) => {
            seen.prompts.push({ text, outputSchema: options?.outputSchema })
            const end: AgentUpdate = {
              _tag: "TurnEnded",
              stopReason,
              ...(result === undefined ? {} : { result }),
            }
            return Stream.make<ReadonlyArray<AgentUpdate>>({ _tag: "Message", text: "..." }, end)
          },
        }
      }),
  })
  return Effect.gen(function* () {
    const planner = yield* Planner
    return yield* planner.plan({ launch, repo: "/work/app", requirement })
  }).pipe(
    Effect.provide(PlannerAgent.pipe(Layer.provide(runtime))),
    Effect.exit,
    Effect.map((exit) => ({ exit, seen })),
    Effect.runPromise,
  )
}

const failure = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined

describe("PlannerAgent", () => {
  test("one read-only session in the repo; the prompt has the locked requirement", async () => {
    const tasks = [task("t1"), task("t2", ["t1"])]
    const { exit, seen } = await plan(JSON.stringify({ tasks }))
    expect(exit).toEqual(Exit.succeed({ tasks }))
    expect(seen.opens).toEqual([{ cwd: "/work/app", access: "read-only" }])
    expect(seen.closed).toBe(1)
    expect(seen.prompts[0]?.outputSchema).toEqual(jsonSchemaOf(PlanAnswer))
    expect(seen.prompts[0]?.text).toContain("Requirement: Add login")
    expect(seen.prompts[0]?.text).toContain("Users log in with an email magic link")
  })

  test("a DAG problem is InvalidPlan", async () => {
    const cases: Array<[unknown, string]> = [
      [[], "no tasks"],
      [Array.from({ length: 31 }, (_, i) => task(`t${i}`)), "31 tasks"],
      [[task("t1"), task("t1")], "duplicate key t1"],
      [[task("t1", ["t9"])], "unknown key t9"],
      [[task("t1", ["t1"])], "t1 depends on itself"],
      [[task("t1", ["t2"]), task("t2", ["t1"]), task("t3")], "cycle between t1, t2"],
    ]
    for (const [tasks, reason] of cases) {
      const { exit } = await plan(JSON.stringify({ tasks }))
      expect(failure(exit)).toMatchObject({ _tag: "InvalidPlan" })
      expect((failure(exit) as { reason: string }).reason).toContain(reason)
    }
  })

  test("a bad answer is AgentProtocolError, and the session still stops", async () => {
    for (const [result, stop, reason] of [
      ["not json", "end_turn", "the answer is not a plan"],
      [JSON.stringify({ tasks: [{ key: "T 1" }] }), "end_turn", "the answer is not a plan"],
      [undefined, "end_turn", "the turn has no answer"],
      [JSON.stringify({ tasks: [task("t1")] }), "cancelled", "the turn stopped: cancelled"],
    ] as const) {
      const { exit, seen } = await plan(result, stop)
      expect(failure(exit)).toMatchObject({ _tag: "AgentProtocolError" })
      expect((failure(exit) as { reason: string }).reason).toContain(reason)
      expect(seen.closed).toBe(1)
    }
  })
})

describe("planDraftProblem", () => {
  /** A DAG: each task depends only on tasks before it. */
  const dag = fc
    .array(fc.array(fc.nat(), { maxLength: 4 }), { minLength: 1, maxLength: 30 })
    .map((deps) => ({
      tasks: deps.map((d, i) =>
        task(`t${i}`, i === 0 ? [] : [...new Set(d.map((n) => `t${n % i}`))]),
      ),
    }))

  test("every DAG is valid, in any order", () => {
    fc.assert(
      fc.property(dag, fc.boolean(), (draft, reverse) => {
        const tasks = reverse ? [...draft.tasks].reverse() : draft.tasks
        expect(planDraftProblem({ tasks })).toBeUndefined()
      }),
    )
  })

  test("a back edge makes a cycle", () => {
    fc.assert(
      fc.property(
        dag.filter((d) => d.tasks.length >= 2),
        (draft) => {
          const last = draft.tasks.length - 1
          // t0 waits for the last task, which waits (through a path) for t0: add that path.
          const tasks = draft.tasks.map((t, i) =>
            i === 0
              ? task("t0", [`t${last}`])
              : i === last
                ? task(t.key, [...new Set([...t.dependsOn, "t0"])])
                : t,
          )
          expect(planDraftProblem({ tasks })).toContain("cycle")
        },
      ),
    )
  })
})
