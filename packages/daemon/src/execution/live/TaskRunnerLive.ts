import {
  type Actor,
  type AgentUpdate,
  conflictReasonBetween,
  type DeviceSettings,
  type HistoryEntry,
  isAppendFile,
  MAX_REWORK_ROUNDS,
  modelSettingsForRequirement,
  type ProjectId,
  type PullRequestText,
  pathsOverlap,
  RepoPath,
  type ReworkRequest,
  RunOutcome,
  sessionModelRequestFor,
  type Task,
  type TaskSpec,
  type WorkForModel,
} from "@agent-os/domain"
import { Duration, Effect, Layer, Option, Schedule, Schema, Stream } from "effect"
import {
  AgentProtocolError,
  AgentRuntime,
  Agents,
  jsonSchemaOf,
  RunLog,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { Git, type GitCommit } from "../../git/index.ts"
import { Permissions } from "../../permission/index.ts"
import { FORGE_REMOTE } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import { type TaskWorktree, TaskWorktrees } from "../TaskWorktrees.ts"

/** The statuses that hold a footprint (R4). */
const IN_FLIGHT: ReadonlyArray<Task["status"]> = ["claimed", "running", "verified", "in_review"]

/** A Conventional Commits header: `type(scope)!: subject`. */
const CONVENTIONAL = /^[a-z]+(\([\w./-]+\))?!?: \S/

export const isConventional = (subject: string) => CONVENTIONAL.test(subject)

/** The paths of a diff that the footprint does not hold. Append files never count. */
export const outsideFootprint = (
  writes: ReadonlyArray<string>,
  changed: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  changed.filter(
    (path) => !isAppendFile(path) && !writes.some((written) => pathsOverlap(written, path)),
  )

/** The last `task.rework.needed` in the history of a task, if the PullRequestSync sent it back. */
export const lastReworkRequest = (
  history: ReadonlyArray<HistoryEntry>,
): ReworkRequest | undefined => {
  const reworkChanges = history.flatMap((entry) =>
    entry.change.type === "task.rework.needed" ? [entry.change.payload] : [],
  )
  const last = reworkChanges.at(-1)
  return last === undefined ? undefined : { reason: last.reason, details: last.details }
}

/** Why the task failed before the user retried it: the last `task.failed` of its history, if any. */
export const lastFailureNote = (history: ReadonlyArray<HistoryEntry>): string | undefined =>
  history
    .flatMap((entry) => (entry.change.type === "task.failed" ? [entry.change.payload.note] : []))
    .at(-1)

/** The part of the prompt for a failed task that the user retried. */
const retryPrompt = (
  workspace: Pick<TaskWorktree, "branch">,
  failureNote: string,
): ReadonlyArray<string> => [
  `An earlier attempt of this task failed: ${failureNote}`,
  `Branch ${workspace.branch} has its commits, if it made any. Go on from them, and fix the cause.`,
]

/** What the agent must fix on its branch, for each reason the PullRequestSync sends a task back. */
const reworkInstructions = (request: ReworkRequest, baseBranch: string): ReadonlyArray<string> => {
  switch (request.reason) {
    case "conflict":
      return [
        `Your pull request has a merge conflict with ${baseBranch}. Files: ${request.details}`,
        `Merge it into your branch: git fetch ${FORGE_REMOTE} ${baseBranch}, then`,
        `git merge -m "chore: merge ${baseBranch}" FETCH_HEAD. Resolve the conflict and commit.`,
      ]
    case "checks-failed":
      return [`Required checks failed on your pull request: ${request.details}`, "Fix the cause."]
    case "changes-requested":
      return [`A reviewer asked for changes on your pull request: ${request.details}`]
  }
}

/** The part of the prompt for a task that the PullRequestSync sent back to the agent. */
const reworkPrompt = (
  task: Task,
  workspace: Pick<TaskWorktree, "branch" | "baseBranch">,
  request: ReworkRequest,
): ReadonlyArray<string> => [
  `This task went back to you (round ${task.reworkRounds} of ${MAX_REWORK_ROUNDS}).`,
  `Branch ${workspace.branch} has your earlier work and an open pull request. Do not start again:`,
  "fix the problem below on this branch, commit, and push.",
  ...reworkInstructions(request, workspace.baseBranch),
]

/** What happened with the task before this attempt that the agent must know. */
export type EarlierWork =
  | { readonly _tag: "Nothing" }
  | { readonly _tag: "SentBack"; readonly request: ReworkRequest }
  | { readonly _tag: "Retried"; readonly failureNote: string }

/** After a retry, `reworkRounds` starts at 0 again: a rework request is always newer than the retry. */
export const earlierWorkOf = (task: Task, history: ReadonlyArray<HistoryEntry>): EarlierWork => {
  const request = task.reworkRounds === 0 ? undefined : lastReworkRequest(history)
  if (request !== undefined) return { _tag: "SentBack", request }
  const failureNote = lastFailureNote(history)
  return failureNote === undefined ? { _tag: "Nothing" } : { _tag: "Retried", failureNote }
}

const earlierWorkPrompt = (
  task: Task,
  workspace: Pick<TaskWorktree, "branch" | "baseBranch">,
  earlierWork: EarlierWork,
): ReadonlyArray<string> => {
  switch (earlierWork._tag) {
    case "Nothing":
      return []
    case "SentBack":
      return reworkPrompt(task, workspace, earlierWork.request)
    case "Retried":
      return retryPrompt(workspace, earlierWork.failureNote)
  }
}

/**
 * The prompt of one attempt: the task, its footprint, the rules for git and, when the
 * PullRequestSync sent the task back or the user retried it, what to fix.
 */
export const attemptPrompt = (
  task: Task,
  workspace: Pick<TaskWorktree, "branch" | "baseBranch">,
  earlierWork: EarlierWork,
): string => {
  const spec = task.spec
  const branch = workspace.branch
  const listOrNone = (items: ReadonlyArray<string>) =>
    items.length === 0 ? "none" : items.join(", ")
  return [
    `You do one task in this git work tree (branch ${branch}).`,
    `Task: ${spec.title}`,
    spec.instructions,
    "Acceptance criteria (check each one):",
    ...spec.acceptanceCriteria.map((criterion, index) => `${index + 1}. ${criterion}`),
    `Write only these paths: ${listOrNone(spec.writes)}. Ask before you need another path.`,
    `Contracts you create: ${listOrNone(spec.provides)}. Contracts from other tasks you use: ${listOrNone(spec.needs)}.`,
    `Contracts on main you change: ${listOrNone(spec.alters)}.`,
    ...earlierWorkPrompt(task, workspace, earlierWork),
    "Commit your work with Conventional Commits messages (type(scope): subject).",
    `Then push it: git push ${FORGE_REMOTE} HEAD:refs/heads/${branch}. Never force-push. Push no other branch.`,
    "Leave no change that is not committed.",
    "Your final answer is JSON: outcome (changed, no-change or failed), summary, and one",
    "criteria line per acceptance criterion, in order: text, met, evidence. For changed, also",
    "pullRequestTitle: a Conventional Commits subject for the pull request.",
  ].join("\n")
}

/** The PR text: the title, and a body with the agent's summary and each criterion. */
export const pullRequestTextOf = (title: string, answer: RunOutcome): PullRequestText => ({
  title,
  body: [
    answer.summary,
    "",
    "Acceptance criteria:",
    ...answer.criteria.map((criterion) => `- [x] ${criterion.text}: ${criterion.evidence}`),
  ].join("\n"),
})

const decodeOutcome = Schema.decodeEffect(Schema.fromJsonString(RunOutcome))
const decodePaths = Schema.decodeUnknownEffect(Schema.Array(RepoPath))

/**
 * `TaskRunner` (docs/execution.md, "One attempt"). Per attempt: `TaskWorktrees.prepareWorktree`,
 * the default agent with `workspace-write` access in the work tree and the work tree's git env,
 * `task.started`, then one turn with `RunOutcome` as `outputSchema`, raced with a heartbeat: a
 * lost claim stops the turn (`ClaimLost`). Each update goes to the `RunLog`. Then the checks, in
 * order: the answer, the criteria, a clean tree, the commits and their messages, the branch on
 * the forge at `HEAD`, the diff against `spec.writes`. The work tree is removed and the run log
 * finished whatever the end.
 * Needs `TaskWorktrees`, `Agents`, `AgentRuntime`, `RunLog`, `Git`, `ForgeApi`, `Settings`,
 * `Permissions`, `Spending`, `ProjectStateStore`, `DeviceIdentity`.
 */
export const TaskRunnerLive = Layer.effect(
  TaskRunner,
  Effect.gen(function* () {
    const { prepareWorktree, removeWorktree } = yield* TaskWorktrees
    const agents = yield* Agents
    // Destructured: the fs-write lint rule matches any `x.open(` call.
    const { open: openSession } = yield* AgentRuntime
    const runLog = yield* RunLog
    const git = yield* Git
    const forge = yield* ForgeApi
    const settings = yield* Settings
    const store = yield* ProjectStateStore
    const permissions = yield* Permissions
    const spending = yield* Spending
    const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }

    /** D11: grow the footprint when no task in flight holds an extra path; else the paths. */
    const allowExtraPathsUnlessOtherTaskHoldsThem = (
      project: ProjectId,
      task: Task,
      extraPaths: ReadonlyArray<RepoPath>,
    ) =>
      store.transaction(
        Effect.gen(function* () {
          const otherTasksInFlight = (yield* store.tasks(project)).filter(
            (other) => other.id !== task.id && IN_FLIGHT.includes(other.status),
          )
          const specWithOnly = (path: RepoPath): TaskSpec => ({
            ...task.spec,
            writes: [path],
            alters: [],
          })
          const pathsHeldByOtherTasks = extraPaths.filter((path) =>
            otherTasksInFlight.some(
              (other) => conflictReasonBetween(other.spec, specWithOnly(path)) !== undefined,
            ),
          )
          if (pathsHeldByOtherTasks.length > 0) return Option.some(pathsHeldByOtherTasks)
          yield* store.applyChange(
            project,
            {
              type: "task.footprint.grown",
              payload: {
                task: task.id,
                paths: [extraPaths[0] as RepoPath, ...extraPaths.slice(1)],
              },
            },
            actor,
          )
          return Option.none<ReadonlyArray<RepoPath>>()
        }),
      )

    const failed = (reason: string): AttemptOutcome => ({ _tag: "Failed", reason })

    /** Why the agent's answer fails the task, if it does. */
    const problemInAnswer = (task: Task, answer: RunOutcome): string | undefined => {
      if (answer.outcome === "failed") return `the agent gave up: ${answer.summary}`
      const criteriaCount = task.spec.acceptanceCriteria.length
      if (answer.criteria.length !== criteriaCount) {
        return `the answer has ${answer.criteria.length} criteria lines, the task has ${criteriaCount}`
      }
      const unmetCriteria = answer.criteria.filter((criterion) => !criterion.met)
      if (unmetCriteria.length === 0) return undefined
      return `criteria not met: ${unmetCriteria.map((criterion) => `${criterion.text} (${criterion.evidence})`).join("; ")}`
    }

    /** Why the commit messages fail the task, if they do. */
    const problemInCommitMessages = (commits: ReadonlyArray<GitCommit>): string | undefined => {
      const badMessages = commits.filter((commit) => !isConventional(commit.subject))
      if (badMessages.length === 0) return undefined
      return `not Conventional Commits: ${badMessages.map((commit) => commit.subject).join("; ")}`
    }

    /** Why the branch on the forge fails the task, if it does: it must be at `headSha`. */
    const problemInPushedBranch = (workspace: TaskWorktree, headSha: string) =>
      Effect.gen(function* () {
        const pushedSha = yield* git.remoteHead({
          repo: workspace.path,
          remote: FORGE_REMOTE,
          branch: workspace.branch,
          auth: yield* forge.gitAuth,
        })
        if (Option.getOrUndefined(pushedSha) === headSha) return undefined
        return `${workspace.branch} on the forge is ${Option.getOrElse(pushedSha, () => "missing")}, not ${headSha}`
      })

    /**
     * The changed paths that the footprint does not hold. They grow the footprint (D11), or,
     * when a task in flight holds one, give a `Conflict`.
     */
    const checkChangedPathsAreAllowed = (
      project: ProjectId,
      task: Task,
      changedPaths: ReadonlyArray<string>,
    ) =>
      Effect.gen(function* () {
        const extraPaths = outsideFootprint(task.spec.writes, changedPaths)
        if (extraPaths.length === 0) return undefined
        const repoPaths = yield* Effect.option(decodePaths(extraPaths))
        if (Option.isNone(repoPaths)) {
          return failed(`paths that are not repo paths: ${extraPaths.join(", ")}`)
        }
        const pathsHeldByOtherTasks = yield* allowExtraPathsUnlessOtherTaskHoldsThem(
          project,
          task,
          repoPaths.value,
        )
        return Option.isSome(pathsHeldByOtherTasks)
          ? ({ _tag: "Conflict", paths: pathsHeldByOtherTasks.value } as const)
          : undefined
      })

    /**
     * Where the task's work starts on the base branch as the forge has it now. The agent may
     * merge the base branch in (rework of a conflict); the diff from the old fork point would
     * then hold the base branch's changes too.
     */
    const forkPointFromBaseBranchNow = (workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const latestBaseCommit = yield* git.fetch({
          repo: workspace.path,
          remote: FORGE_REMOTE,
          branch: workspace.baseBranch,
          auth: yield* forge.gitAuth,
        })
        return yield* git.mergeBase(workspace.path, latestBaseCommit, "HEAD")
      })

    /** The checks after the turn. A failed check is a `Failed` outcome, not an error. */
    const checkAgentWork = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      answer: RunOutcome,
    ) =>
      Effect.gen(function* () {
        const answerProblem = problemInAnswer(task, answer)
        if (answerProblem !== undefined) return failed(answerProblem)
        if (!(yield* git.isClean(workspace.path))) {
          return failed("the work tree has changes that are not committed")
        }
        const commitWhereBranchStarted = yield* forkPointFromBaseBranchNow(workspace)
        const commits = yield* git.log(workspace.path, commitWhereBranchStarted)
        const changedPaths = yield* git.diffNames(workspace.path, commitWhereBranchStarted)
        if (answer.outcome === "no-change") {
          return changedPaths.length === 0
            ? ({ _tag: "NoChange", reason: answer.summary } as const)
            : failed(`the answer says no change, but ${changedPaths.length} paths changed`)
        }
        const headCommit = commits.at(-1)
        if (headCommit === undefined || changedPaths.length === 0) {
          return failed("the agent made no commit")
        }
        const commitProblem = problemInCommitMessages(commits)
        if (commitProblem !== undefined) return failed(commitProblem)
        const pullRequestTitle = answer.pullRequestTitle
        if (pullRequestTitle === undefined) return failed("the answer has no pull request title")
        if (!isConventional(pullRequestTitle)) {
          return failed(`the pull request title is not Conventional Commits: ${pullRequestTitle}`)
        }
        const pushProblem = yield* problemInPushedBranch(workspace, headCommit.sha)
        if (pushProblem !== undefined) return failed(pushProblem)
        const footprintOutcome = yield* checkChangedPathsAreAllowed(project, task, changedPaths)
        if (footprintOutcome !== undefined) return footprintOutcome
        return {
          _tag: "Verified",
          branch: workspace.branch,
          head: headCommit.sha,
          pullRequest: pullRequestTextOf(pullRequestTitle, answer),
        } as const
      })

    /** Renews the claim on each heartbeat; never ends. `ClaimLost` when the claim is gone. */
    const keepClaimAlive = (project: ProjectId, task: Task, settingsNow: DeviceSettings) =>
      store
        .extendClaim(project, task.id, Duration.seconds(settingsNow["execution.leaseSeconds"]))
        .pipe(
          Effect.repeat(
            Schedule.spaced(Duration.seconds(settingsNow["execution.heartbeatSeconds"])),
          ),
          Effect.andThen(Effect.never),
        )

    /** The `RunOutcome` in the result of the turn's end. */
    const readRunOutcome = (updates: ReadonlyArray<AgentUpdate>) =>
      Effect.gen(function* () {
        const lastTurnEndedUpdate = updates.filter((update) => update._tag === "TurnEnded").at(-1)
        if (
          lastTurnEndedUpdate?._tag !== "TurnEnded" ||
          lastTurnEndedUpdate.stopReason !== "end_turn"
        ) {
          return yield* new AgentProtocolError({
            reason: `the turn did not end: ${lastTurnEndedUpdate?._tag === "TurnEnded" ? lastTurnEndedUpdate.stopReason : "no end"}`,
          })
        }
        return yield* decodeOutcome(lastTurnEndedUpdate.result ?? "").pipe(
          Effect.mapError(
            (error) =>
              new AgentProtocolError({
                reason: `the answer is not a run outcome: ${error.message}`,
              }),
          ),
        )
      })

    const readEarlierWork = (project: ProjectId, task: Task) =>
      Effect.map(store.history(project, task.id), (history) => earlierWorkOf(task, history))

    /** The facts of the attempt that choose the tier in Auto (`chooseModelTier`). */
    const workForModelOf = (project: ProjectId, task: Task) =>
      Effect.map(
        store.tasks(project),
        (tasks): WorkForModel => ({
          _tag: "TaskAttempt",
          spec: task.spec,
          failedAttempts: task.failedAttempts,
          attemptsBeforeLastRetry: task.attemptsBeforeLastRetry,
          reworkRounds: task.reworkRounds,
          tasksThatNeedItsContracts: tasks.filter(
            (other) =>
              other.id !== task.id &&
              other.spec.needs.some((contract) => task.spec.provides.includes(contract)),
          ).length,
        }),
      )

    /** One agent turn in the work tree, raced with the heartbeat; each update to the run log. */
    const runAgentTurn = (project: ProjectId, task: Task, workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const earlierWork = yield* readEarlierWork(project, task)
        const settingsNow = yield* settings.get
        const agent = yield* agents.default
        const work = yield* workForModelOf(project, task)
        const requirement = yield* store.requirement(project, task.requirementId).pipe(
          // A task is planned from its requirement, and a requirement row is never deleted.
          Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
        )
        const session = yield* openSession({
          launch: agent.launch,
          cwd: workspace.path,
          access: "workspace-write",
          env: workspace.env,
          recordUsage: yield* spending.recorderForNewRun({
            project,
            agent: agent.name,
            work: {
              _tag: "TaskAttempt",
              requirement: task.requirementId,
              task: task.id,
              attempt: task.attempts,
            },
          }),
          answerToolCall: yield* permissions.answererForAttempt({
            project,
            task: task.id,
            attempt: task.attempts,
          }),
          model: sessionModelRequestFor(
            modelSettingsForRequirement(agent.modelSettings, requirement.effortLimit),
            work,
          ),
        })
        yield* store.applyChange(
          project,
          { type: "task.started", payload: { task: task.id, attempt: task.attempts } },
          actor,
        )
        const updates = session
          .prompt(attemptPrompt(task, workspace, earlierWork), {
            outputSchema: jsonSchemaOf(RunOutcome),
          })
          .pipe(Stream.tap((update) => runLog.write(project, task.id, task.attempts, update)))
        const allUpdates = yield* Effect.raceFirst(
          Stream.runCollect(updates),
          keepClaimAlive(project, task, settingsNow),
        )
        return yield* readRunOutcome(allUpdates)
      })

    return TaskRunner.of({
      runAttempt: (project, task) =>
        Effect.gen(function* () {
          const workspace = yield* prepareWorktree(project, task)
          const finishRunLogAndRemoveWorkspace = Effect.all([
            runLog.finish(project, task.id, task.attempts),
            removeWorktree(project, workspace).pipe(
              Effect.catch((error) => Effect.logWarning("work tree not removed", error)),
            ),
          ])
          return yield* runAgentTurn(project, task, workspace).pipe(
            Effect.flatMap((answer) => checkAgentWork(project, task, workspace, answer)),
            Effect.scoped,
            Effect.ensuring(finishRunLogAndRemoveWorkspace),
          )
        }),
    })
  }),
)
