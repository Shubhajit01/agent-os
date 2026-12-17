import {
  InvalidPlan,
  MAX_PLAN_TASKS,
  type PlanDraft,
  PlanDraftTask,
  type Requirement,
} from "@agent-os/domain"
import { Effect, Layer, Schema } from "effect"
import { AgentRuntime, agentJsonTurn } from "../../agent/index.ts"
import { Planner } from "../Planner.ts"

/**
 * The agent's answer: `PlanDraft` without its size check, so that no tasks or too many is an
 * `InvalidPlan` (a plan problem), not an `AgentProtocolError` (a bad answer).
 */
export const PlanAnswer = Schema.Struct({ tasks: Schema.Array(PlanDraftTask) })

/**
 * Why a plan draft is not a valid DAG, or `undefined` when it is: 1 to 30 tasks, unique keys,
 * every dependency names another task of the draft, and no cycle (invariant 2).
 */
export const planDraftProblem = (draft: typeof PlanAnswer.Type): string | undefined => {
  if (draft.tasks.length === 0) return "the plan has no tasks"
  if (draft.tasks.length > MAX_PLAN_TASKS) {
    return `the plan has ${draft.tasks.length} tasks; the most is ${MAX_PLAN_TASKS}`
  }
  const keys = new Set<string>()
  for (const task of draft.tasks) {
    if (keys.has(task.key)) return `duplicate key ${task.key}`
    keys.add(task.key)
  }
  for (const task of draft.tasks) {
    for (const dep of task.dependsOn) {
      if (dep === task.key) return `${task.key} depends on itself`
      if (!keys.has(dep)) return `${task.key} depends on unknown key ${dep}`
    }
  }
  // Kahn: take tasks with no open dependency until none is left; what stays is in a cycle.
  const open = new Map(draft.tasks.map((t) => [t.key as string, new Set<string>(t.dependsOn)]))
  let progress = true
  while (progress) {
    progress = false
    for (const [key, deps] of open) {
      if ([...deps].every((d) => !open.has(d))) {
        open.delete(key)
        progress = true
      }
    }
  }
  return open.size === 0 ? undefined : `cycle between ${[...open.keys()].sort().join(", ")}`
}

/**
 * The prompt of the planning turn: the instructions and the locked requirement (its text and
 * structured form; not the refinement chat).
 */
export const planningPrompt = (requirement: Requirement): string =>
  [
    "You plan the work for one software requirement in the repository in your working folder.",
    "Read the code to plan well. Do not change any file.",
    "Split the work into small tasks. Each task is done by a coding agent in one session and",
    "gives one pull request. Use as few tasks as the work needs (at most 30).",
    "Answer as JSON with one field, tasks: an array. Each task has:",
    '- "key": a short unique ID, such as "t1" (lowercase letters, digits, "-" or "_").',
    '- "title": one line.',
    '- "instructions": what to change, for the agent that does the task.',
    '- "acceptanceCriteria": how to know the task is done.',
    '- "dependsOn": the keys of the tasks that must be done first. No cycles.',
    "",
    `Requirement: ${requirement.text}`,
    ...(requirement.structured === undefined
      ? []
      : [`Structured form: ${JSON.stringify(requirement.structured)}`]),
  ].join("\n")

/**
 * The live `Planner`: one `read-only` agent session in the repo, one prompt with
 * `outputSchema` = `PlanDraft`, then the DAG checks (docs/slice6-planning.md). Needs
 * `AgentRuntime`.
 */
export const PlannerAgent = Layer.effect(
  Planner,
  Effect.gen(function* () {
    const runtime = yield* AgentRuntime
    return Planner.of({
      plan: ({ launch, repo, requirement }) =>
        Effect.gen(function* () {
          const draft = yield* agentJsonTurn({
            launch,
            cwd: repo,
            access: "read-only",
            prompt: planningPrompt(requirement),
            schema: PlanAnswer,
            what: "a plan",
          }).pipe(Effect.provideService(AgentRuntime, runtime))
          const problem = planDraftProblem(draft)
          if (problem !== undefined) return yield* new InvalidPlan({ reason: problem })
          const plan: PlanDraft = draft
          return plan
        }),
    })
  }),
)
