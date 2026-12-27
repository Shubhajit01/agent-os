import {
  CONTRACT_KINDS,
  deriveDependenciesAndConflicts,
  PlanDraftTask,
  type Requirement,
} from "@agent-os/domain"
import { Effect, FileSystem, Layer, Path, Result, Schema } from "effect"
import { AgentRuntime, agentJsonTurn } from "../../agent/index.ts"
import { Planner, type ReplacementContext, type UnfinishedWork } from "../Planner.ts"

/**
 * The agent's answer: `PlanDraft` without its size check, so that no tasks or too many is an
 * `InvalidPlan` from `TaskGraph.derive` (a plan problem), not an `AgentProtocolError`.
 */
export const PlanAnswer = Schema.Struct({ tasks: Schema.Array(PlanDraftTask) })

/**
 * For a replacement: what the older requirement built (on `main` already) and the contracts that
 * waiting tasks need again (V8).
 */
const replacementLines = (replacement: ReplacementContext): ReadonlyArray<string> => [
  "",
  "This requirement replaces an older one. Its unfinished tasks are discarded; plan only what",
  "is still to do. Do not plan again the work of its done tasks: it is on the main branch.",
  `Older requirement: ${replacement.replaced.text}`,
  ...(replacement.replaced.structured === undefined
    ? []
    : [`Older structured form: ${JSON.stringify(replacement.replaced.structured)}`]),
  ...(replacement.builtTasks.length === 0
    ? ["Done tasks of the older requirement: none."]
    : [
        "Done tasks of the older requirement (on the main branch):",
        ...replacement.builtTasks.map((t) => `- ${t.spec.title}`),
      ]),
  ...(replacement.contractsToProvideAgain.length === 0
    ? []
    : [
        "Tasks of other requirements wait for these contracts. Your plan must provide each one:",
        ...replacement.contractsToProvideAgain.map((c) => `- ${c.contract}`),
      ]),
]

/**
 * The prompt of the planning turn: the instructions (facts per task, not edges), the locked
 * requirement (text and structured form; not the chat) and the open work of the project.
 */
export const planningPrompt = (
  requirement: Requirement,
  openWork: UnfinishedWork,
  replacement?: ReplacementContext,
): string => {
  const openContracts = [...new Set(openWork.tasks.flatMap((t) => t.spec.provides))].sort()
  return [
    "You plan the work for one software requirement in the repository in your working folder.",
    "Read the code to plan well. Do not change any file.",
    "Split the work into small tasks. Each task is done by a coding agent in one session and",
    "gives one pull request. Use as few tasks as the work needs (at most 30).",
    "Do not give dependencies between tasks: give facts. Code derives the order from them.",
    `A contract is "kind:name". Kinds: ${CONTRACT_KINDS.join(", ")}. Example: service:RunLog.`,
    "Answer as JSON with one field, tasks: an array. Each task has:",
    '- "key": a short unique ID, such as "t1" (lowercase letters, digits, "-" or "_").',
    '- "title": one line.',
    '- "instructions": what to change, for the agent that does the task.',
    '- "acceptanceCriteria": how to know the task is done.',
    '- "provides": new contracts that this task creates. One task per contract.',
    '- "needs": new contracts from other tasks (this plan or the open contracts below).',
    '- "uses": contracts already on the main branch that this task uses.',
    '- "alters": contracts already on the main branch that this task changes or deletes.',
    '- "writes": repository paths the task creates, changes, renames (old and new) or deletes.',
    '  Relative, such as "packages/domain/src/Task.ts". A folder ends with "/" and covers all',
    "  under it; give a folder only when it is new, or at least 3 levels deep. A task with no",
    '  file change must provide a "step:" contract.',
    '- "complexity": "small", "usual" or "hard". It chooses the model for the task. Small: one or',
    "  two files and clear steps. Hard: a new design, many files, or a tricky change. Else usual.",
    "",
    `Requirement: ${requirement.text}`,
    ...(requirement.structured === undefined
      ? []
      : [`Structured form: ${JSON.stringify(requirement.structured)}`]),
    "",
    openContracts.length === 0
      ? "Open contracts from unfinished tasks: none."
      : `Open contracts from unfinished tasks (you can need them): ${openContracts.join(", ")}`,
    ...(openWork.requirements.length === 0
      ? []
      : [
          "Other locked requirements, not planned yet (do not do their work):",
          ...openWork.requirements.map((r) => `- ${r.text}`),
        ]),
    ...(replacement === undefined ? [] : replacementLines(replacement)),
  ].join("\n")
}

/**
 * The live `Planner`: one `read-only` agent session in the repo, one prompt with
 * `outputSchema` = `PlanAnswer`, then `TaskGraph.derive` with the open tasks and the folders
 * that exist in the repo (docs/planning.md). A plan that breaks a rule goes back to the agent once,
 * in the same session. Needs `AgentRuntime` and `FileSystem`.
 */
export const PlannerAgent = Layer.effect(
  Planner,
  Effect.gen(function* () {
    const runtime = yield* AgentRuntime
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const foldersThatExist = (repo: string, tasks: ReadonlyArray<PlanDraftTask>) =>
      Effect.filter(
        new Set(tasks.flatMap((task) => task.writes.filter((written) => written.endsWith("/")))),
        (folder) => fs.exists(path.join(repo, folder)).pipe(Effect.orElseSucceed(() => false)),
      )

    /** `InvalidPlan` when the tasks break a rule of the task graph (V1 to V8). */
    const checkTasksMakeValidGraph = (
      repo: string,
      openWork: UnfinishedWork,
      replacement: ReplacementContext | undefined,
      tasks: ReadonlyArray<PlanDraftTask>,
    ) =>
      Effect.gen(function* () {
        const graph = deriveDependenciesAndConflicts({
          plan: tasks.map(({ key, ...spec }) => ({ key, spec })),
          open: openWork.tasks,
          existingFolders: new Set(yield* foldersThatExist(repo, tasks)),
          ...(replacement === undefined
            ? {}
            : { contractsToProvideAgain: replacement.contractsToProvideAgain }),
        })
        if (Result.isFailure(graph)) return yield* graph.failure
      })

    return Planner.of({
      askAgentForTasks: ({
        launch,
        recordUsage,
        model,
        repo,
        requirement,
        openWork,
        replacement,
      }) =>
        agentJsonTurn({
          launch,
          cwd: repo,
          access: "read-only",
          recordUsage,
          model,
          prompt: planningPrompt(requirement, openWork, replacement),
          schema: PlanAnswer,
          what: "a plan",
          checkAnswer: ({ tasks }) => checkTasksMakeValidGraph(repo, openWork, replacement, tasks),
        }).pipe(Effect.provideService(AgentRuntime, runtime)),
    })
  }),
)
