import { describe, expect, test } from "bun:test"
import {
  type AgentAccess,
  type AgentLaunch,
  type AgentUpdate,
  type Contract,
  type Requirement,
  type RequirementId,
  RequirementNumber,
  type RequirementText,
  type RequirementVersion,
  type StopReason,
  type Task,
  type TaskId,
  TaskNumber,
  type UnfinishedTask,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, FileSystem, Layer, Stream } from "effect"
import { AgentRuntime, jsonSchemaOf } from "../../agent/index.ts"
import { Planner, type UnfinishedWork } from "../Planner.ts"
import { PlanAnswer, PlannerAgent, planningPrompt } from "./PlannerAgent.ts"

const launch: AgentLaunch = { _tag: "Acp", command: "fake-agent", args: [] }
const requirement = (n: number, text: string): Requirement => ({
  id: `req_01JF${"0".repeat(21)}${n}` as RequirementId,
  number: RequirementNumber.make(n),
  version: 1 as RequirementVersion,
  text: text as RequirementText,
  status: "locked",
  structured: {
    goal: "Users log in with an email magic link",
    acceptanceCriteria: ["A link logs the user in"],
    constraints: [],
    outOfScope: ["Passwords"],
  },
})
const R = requirement(1, "Add login")

/** A task of the agent's answer. */
const task = (
  key: string,
  facts: { provides?: string[]; needs?: string[]; writes?: string[] } = {},
) => ({
  key,
  title: `Task ${key}`,
  instructions: "Do it",
  acceptanceCriteria: ["Done"],
  provides: facts.provides ?? [],
  needs: facts.needs ?? [],
  uses: [],
  alters: [],
  writes: facts.writes ?? [`${key}.ts`],
})

const { key: _key, ...openSpec } = task("o1", { provides: ["service:RunLog"] })
/** An unfinished task of another requirement that provides `service:RunLog`. */
const openTask = { key: "tsk_open", spec: openSpec, dependsOn: [] } as unknown as UnfinishedTask
const noWork: UnfinishedWork = { tasks: [], requirements: [] }

interface Seen {
  opens: Array<{ cwd: string; access: AgentAccess }>
  prompts: Array<{ text: string; outputSchema: unknown }>
  closed: number
}

/**
 * Plans with a fake agent whose turns end with `result`, or with `repairedResult` after the first
 * one. The repo is a temp folder with
 * the folders in `folders`.
 */
const plan = (
  result: string | undefined,
  options: {
    readonly stopReason?: StopReason
    readonly openWork?: UnfinishedWork
    readonly folders?: ReadonlyArray<string>
    readonly repairedResult?: string
  } = {},
) => {
  const seen: Seen = { opens: [], prompts: [], closed: 0 }
  const runtime = Layer.succeed(AgentRuntime, {
    signInState: () => Effect.die("not used"),
    signIn: () => Effect.die("not used"),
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
          conversation: "New",
          prompt: (text, promptOptions) => {
            seen.prompts.push({ text, outputSchema: promptOptions?.outputSchema })
            const resultOfTurn =
              seen.prompts.length === 1 ? result : (options.repairedResult ?? result)
            const end: AgentUpdate = {
              _tag: "TurnEnded",
              stopReason: options.stopReason ?? "end_turn",
              ...(resultOfTurn === undefined ? {} : { result: resultOfTurn }),
            }
            return Stream.make<ReadonlyArray<AgentUpdate>>({ _tag: "Message", text: "..." }, end)
          },
        }
      }),
  })
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const repo = yield* fs.makeTempDirectoryScoped()
    for (const folder of options.folders ?? []) {
      yield* fs.makeDirectory(`${repo}/${folder}`, { recursive: true })
    }
    const planner = yield* Planner
    const exit = yield* Effect.exit(
      planner.askAgentForTasks({
        launch,
        recordUsage: () => Effect.void,
        model: { model: { _tag: "AgentsOwnChoice" }, effortLimit: { _tag: "NoLimit" } },
        repo,
        requirement: R,
        openWork: options.openWork ?? noWork,
      }),
    )
    return { exit, seen, repo }
  }).pipe(
    Effect.scoped,
    Effect.provide(
      PlannerAgent.pipe(Layer.provide(runtime), Layer.provideMerge(BunServices.layer)),
    ),
    Effect.runPromise,
  )
}

const failure = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined
const answer = (...tasks: ReadonlyArray<ReturnType<typeof task>>) => JSON.stringify({ tasks })

describe("PlannerAgent", () => {
  test("one read-only session in the repo; the prompt has the requirement and the open work", async () => {
    const tasks = [
      task("t1", { provides: ["rpc:task.logs"], needs: ["service:RunLog"] }),
      task("t2", { needs: ["rpc:task.logs"] }),
    ]
    const { exit, seen, repo } = await plan(answer(...tasks), {
      openWork: { tasks: [openTask], requirements: [requirement(2, "Dark mode")] },
    })
    expect(exit).toEqual(Exit.succeed({ tasks }) as unknown as typeof exit)
    expect(seen.opens).toEqual([{ cwd: repo, access: "read-only" }])
    expect(seen.closed).toBe(1)
    expect(seen.prompts[0]?.outputSchema).toEqual(jsonSchemaOf(PlanAnswer))
    const text = seen.prompts[0]?.text ?? ""
    expect(text).toContain("Requirement: Add login")
    expect(text).toContain("Users log in with an email magic link")
    expect(text).toContain(
      "Open contracts from unfinished tasks (you can need them): service:RunLog",
    )
    expect(text).toContain("- Dark mode")
    expect(text).toContain("Do not give dependencies between tasks: give facts.")
  })

  test("TaskGraph rules give InvalidPlan, with the open work and the repo's folders", async () => {
    const cases: Array<[string, Parameters<typeof plan>[1], string]> = [
      [answer(), {}, "no tasks"],
      [
        answer(
          task("t1", { provides: ["rpc:task.logs"] }),
          task("t2", { needs: ["rpc:task.log"] }),
        ),
        {},
        "did you mean rpc:task.logs?",
      ],
      [
        answer(task("t1", { provides: ["service:RunLog"] })),
        { openWork: { tasks: [openTask], requirements: [] } },
        "service:RunLog has two providers: tsk_open and t1",
      ],
      [
        answer(
          task("t1", { provides: ["rpc:a"], needs: ["rpc:b"] }),
          task("t2", { provides: ["rpc:b"], needs: ["rpc:a"] }),
        ),
        {},
        "cycle between t1, t2",
      ],
      [answer(task("t1", { writes: ["src/"] })), { folders: ["src"] }, "at least 3 levels deep"],
    ]
    for (const [result, options, reason] of cases) {
      const { exit, seen } = await plan(result, options)
      expect(failure(exit)).toMatchObject({ _tag: "InvalidPlan" })
      expect((failure(exit) as { reason: string }).reason).toContain(reason)
      expect(seen.closed).toBe(1)
    }
    // A new folder is a valid footprint at any depth.
    const { exit } = await plan(answer(task("t1", { writes: ["src/"] })))
    expect(Exit.isSuccess(exit)).toBe(true)
  })

  test("a bad answer is AgentProtocolError, and the session still stops", async () => {
    for (const [result, stop, reason] of [
      ["not json", "end_turn", "the answer is not a plan"],
      [JSON.stringify({ tasks: [{ ...task("t1"), writes: ["/abs"] }] }), "end_turn", "not a plan"],
      [
        JSON.stringify({ tasks: [{ ...task("t1"), provides: ["nokind"] }] }),
        "end_turn",
        "not a plan",
      ],
      [undefined, "end_turn", "the turn has no answer"],
      [answer(task("t1")), "cancelled", "the turn stopped: cancelled"],
    ] as const) {
      const { exit, seen } = await plan(result, { stopReason: stop })
      expect(failure(exit)).toMatchObject({ _tag: "AgentProtocolError" })
      expect((failure(exit) as { reason: string }).reason).toContain(reason)
      expect(seen.closed).toBe(1)
    }
  })

  test("a plan that breaks a rule, or is not a plan, is repaired once in the same session", async () => {
    const good = answer(task("t1"))
    for (const [bad, problem] of [
      [answer(task("t1", { needs: ["rpc:nobody"] })), "rpc:nobody"],
      ["not json", "the answer is not a plan"],
    ] as const) {
      const { exit, seen } = await plan(bad, { repairedResult: good })
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(seen.opens).toHaveLength(1)
      expect(seen.prompts).toHaveLength(2)
      expect(seen.prompts[1]?.text).toContain(problem)
      expect(seen.prompts[1]?.outputSchema).toEqual(jsonSchemaOf(PlanAnswer))
    }
    const { seen } = await plan(answer())
    expect(seen.prompts).toHaveLength(2)
  })

  test("a turn that did not end well is not repaired", async () => {
    const { seen } = await plan(answer(task("t1")), { stopReason: "cancelled" })
    expect(seen.prompts).toHaveLength(1)
  })

  test("a replacement: the prompt has the older requirement, what it built, and the contracts", () => {
    const built: Task = {
      id: `tsk_${"0".repeat(25)}1` as TaskId,
      number: TaskNumber.make(1),
      requirementId: requirement(2, "Login").id,
      requirementVersion: 1 as RequirementVersion,
      dependsOn: [],
      spec: { ...openTask.spec, title: "Session table" },
      status: "done",
      attempts: 1,
      attemptsBeforeLastRetry: 0,
      failedAttempts: 0,
      reworkRounds: 0,
    }
    const text = planningPrompt(
      requirement(1, "Login by link"),
      { tasks: [], requirements: [] },
      {
        replaced: requirement(2, "Login with password"),
        builtTasks: [built],
        contractsToProvideAgain: [{ contract: "rpc:auth" as Contract, neededBy: [] }],
      },
    )
    expect(text).toContain("This requirement replaces an older one.")
    expect(text).toContain("Older requirement: Login with password")
    expect(text).toContain("- Session table")
    expect(text).toContain("Your plan must provide each one:\n- rpc:auth")
  })
})
