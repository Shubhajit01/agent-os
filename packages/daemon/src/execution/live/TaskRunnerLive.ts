import {
  type Actor,
  type AgentUpdate,
  attemptTokenLimitIsReached,
  conflictReasonBetween,
  type DeviceSettings,
  type HistoryEntry,
  isAppendFile,
  MAX_REWORK_ROUNDS,
  MERGE_CONFLICT_DETAILS,
  modelSettingsForRequirement,
  type ProjectCommand,
  type ProjectCommands,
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
import {
  Array as Arr,
  type Cause,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Schedule,
  Schema,
  Stream,
} from "effect"
import { ChildProcessSpawner } from "effect/process"
import {
  AgentProtocolError,
  AgentRuntime,
  type AgentSession,
  Agents,
  jsonSchemaOf,
  RunLog,
  repairPrompt,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { Git, SECRET_FILE_PATTERNS } from "../../git/index.ts"
import { Permissions } from "../../permission/index.ts"
import { CommandsOfProjects } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { type AttemptError, type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import { type TaskWorktree, TaskWorktrees } from "../TaskWorktrees.ts"
import {
  type CommandsOfAttempt,
  commandFailurePrompt,
  commandsPrompt,
  type InstallResult,
  programOutputPrompt,
} from "./commandsPrompt.ts"
import { type CommandFailure, runProjectCommand } from "./runProjectCommand.ts"

/**
 * The attempt used as many tokens as the limit (setting `execution.attemptTokenLimit`). It stops
 * the attempt as an error, so that its work is kept like the work of any stopped attempt.
 */
class AttemptTokenLimitReached extends Schema.TaggedError<AttemptTokenLimitReached>()(
  "AttemptTokenLimitReached",
  { limit: Schema.Int },
) {}

/** The agent's session, and the wait that fails when the attempt has used as many tokens as its limit. */
interface AgentSessionOfAttempt {
  readonly session: AgentSession
  readonly stopWhenTokenLimitIsReached: Effect.Effect<never, AttemptTokenLimitReached>
}

const failedBecauseOfTokenLimit = (limit: number): AttemptOutcome => ({
  _tag: "Failed",
  reason: `The attempt stopped at its limit of ${limit} tokens (setting execution.attemptTokenLimit).`,
})

/** The statuses that hold a footprint (R4). */
const IN_FLIGHT: ReadonlyArray<Task["status"]> = ["claimed", "running", "verified", "in_review"]

/** A daemon that stops waits for its attempts, so this must be short. */
const TIME_TO_KEEP_UNFINISHED_WORK = Duration.seconds(10)

/** Long enough for a first install with an empty cache. */
const LONGEST_INSTALL = Duration.minutes(10)

/** For each check: a test suite that waits for something forever must not hold the task. */
const LONGEST_CHECK = Duration.minutes(15)

/** Until the user confirms the commands of a project, Agent OS runs none. */
const NO_COMMANDS: ProjectCommands = { checks: [] }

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
  if (last === undefined) return undefined
  const { task: _task, ...request } = last
  return request
}

/** An agent can have worked on the branch after the task was sent back the last time. */
const anAttemptStartedSinceTheReworkRequest = (history: ReadonlyArray<HistoryEntry>): boolean => {
  const types = history.map((entry) => entry.change.type)
  return types.lastIndexOf("task.started") > types.lastIndexOf("task.rework.needed")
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
  `Branch ${workspace.branch} has its work, if it made any. Go on from it, and fix the cause.`,
]

/** The part of the prompt for a task whose last attempt stopped before its end. */
const unfinishedWorkPrompt = (
  workspace: Pick<TaskWorktree, "branch" | "base">,
): ReadonlyArray<string> => [
  `An earlier attempt of this task stopped before its end. Branch ${workspace.branch} has its`,
  `unfinished work: see git diff ${workspace.base} HEAD. Check it, then go on from it. Do not start again.`,
]

/** The problems of the pull request that are left after Agent OS merged the base branch. */
const problemsBesidesTheConflict = (details: string): ReadonlyArray<string> => {
  const otherProblems = details.replace(MERGE_CONFLICT_DETAILS, "").trim()
  return otherProblems === "" ? [] : [`Also fix: ${otherProblems}`]
}

const mergeInstructions = (baseBranch: string, merge: BaseBranchMerge): ReadonlyArray<string> => {
  if (merge._tag === "Committed") {
    return [`${baseBranch} is merged into your branch. Check that your work is still correct.`]
  }
  return [
    `Agent OS started the merge of ${baseBranch} into your branch and did not commit it.`,
    ...(merge.filesInConflict.length === 0
      ? ["No file has a conflict. Check that your work is still correct."]
      : [
          `Resolve the conflict in these files: ${merge.filesInConflict.join(", ")}`,
          "A file with no conflict marks was deleted on one side, or is binary: see git status,",
          "and decide if it stays.",
          "Do not edit a lock file by hand: make it again with the package manager.",
        ]),
  ]
}

const conflictInstructions = (
  details: string,
  baseBranch: string,
  merge: BaseBranchMerge,
): ReadonlyArray<string> => [
  `Your pull request had a merge conflict with ${baseBranch}. Do not run git fetch or git merge.`,
  ...mergeInstructions(baseBranch, merge),
  ...problemsBesidesTheConflict(details),
]

/** The CI log saves the agent the search for the failure: it has no access to the forge. */
const failedCheckLogsPrompt = (request: ReworkRequest): ReadonlyArray<string> =>
  (request.failedCheckLogs ?? []).flatMap(({ check, lastLines }) =>
    programOutputPrompt(`The last lines of the CI log of ${check}`, "ci-log", lastLines),
  )

/** What the agent must fix on its branch, for each reason the PullRequestSync sends a task back. */
const reworkInstructions = (
  request: ReworkRequest,
  baseBranch: string,
  merge: BaseBranchMerge,
): ReadonlyArray<string> => {
  switch (request.reason) {
    case "conflict":
      return conflictInstructions(request.details, baseBranch, merge)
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
  { request, baseBranchMerge, anAttemptStartedSinceThen }: SentBackWork,
): ReadonlyArray<string> => [
  `This task went back to you (round ${task.reworkRounds} of ${MAX_REWORK_ROUNDS}).`,
  `Branch ${workspace.branch} has your earlier work and an open pull request. Do not start again:`,
  "fix the problem below in this folder.",
  ...reworkInstructions(request, workspace.baseBranch, baseBranchMerge),
  ...failedCheckLogsPrompt(request),
  ...(anAttemptStartedSinceThen
    ? ["An earlier attempt at this stopped before its end: check the work that it left."]
    : []),
]

/** The merge of the base branch into the work tree, which Agent OS does for a conflict. */
export type BaseBranchMerge =
  | { readonly _tag: "WaitingForCommit"; readonly filesInConflict: ReadonlyArray<string> }
  | { readonly _tag: "Committed" }

type SentBackWork = {
  readonly _tag: "SentBack"
  readonly request: ReworkRequest
  readonly anAttemptStartedSinceThen: boolean
  /** `Committed` also when the reason is not a conflict: nothing reads it then. */
  readonly baseBranchMerge: BaseBranchMerge
}

/** What happened with the task before this attempt that the agent must know. */
export type EarlierWork =
  | { readonly _tag: "Nothing" }
  | SentBackWork
  | { readonly _tag: "Retried"; readonly failureNote: string }
  | { readonly _tag: "Unfinished" }

/** After a retry, `reworkRounds` starts at 0 again: a rework request is always newer than the retry. */
export const earlierWorkOf = (
  task: Task,
  history: ReadonlyArray<HistoryEntry>,
  commitsOnBranch: number,
): EarlierWork => {
  const request = task.reworkRounds === 0 ? undefined : lastReworkRequest(history)
  if (request !== undefined) {
    return {
      _tag: "SentBack",
      request,
      anAttemptStartedSinceThen: anAttemptStartedSinceTheReworkRequest(history),
      baseBranchMerge: { _tag: "Committed" },
    }
  }
  const failureNote = lastFailureNote(history)
  if (failureNote !== undefined) return { _tag: "Retried", failureNote }
  return commitsOnBranch > 0 ? { _tag: "Unfinished" } : { _tag: "Nothing" }
}

const earlierWorkPrompt = (
  task: Task,
  workspace: Pick<TaskWorktree, "branch" | "baseBranch" | "base">,
  earlierWork: EarlierWork,
): ReadonlyArray<string> => {
  switch (earlierWork._tag) {
    case "Nothing":
      return []
    case "SentBack":
      return reworkPrompt(task, workspace, earlierWork)
    case "Retried":
      return retryPrompt(workspace, earlierWork.failureNote)
    case "Unfinished":
      return unfinishedWorkPrompt(workspace)
  }
}

/**
 * The prompt of one attempt: the task, its footprint, the rules for git, the commands that Agent OS
 * runs, and what is there from earlier attempts: a task that was sent back, one that the user
 * retried, or unfinished work.
 */
export const attemptPrompt = (
  task: Task,
  workspace: Pick<TaskWorktree, "branch" | "baseBranch" | "base">,
  earlierWork: EarlierWork,
  commands: CommandsOfAttempt,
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
    ...commandsPrompt(commands),
    "Do not commit and do not push: Agent OS commits and pushes every file in this folder that",
    ".gitignore does not leave out. Delete files that you made only for a test, and make no git",
    `repository in it. New files that look like secrets are not committed: ${SECRET_FILE_PATTERNS.join(", ")}.`,
    "The work must not need them: a test can make its own key.",
    "Keep your text short: while you work, at most one short sentence before a group of tool calls.",
    "Your final answer is JSON: outcome (changed, no-change or failed), summary (at most three short",
    "sentences), and one criteria line per acceptance criterion, in the same order: met, and evidence",
    "in one short sentence. Do not repeat the criterion. The outcome is about the",
    "whole branch: when it has the work already, from you or an earlier attempt, answer changed, not",
    "no-change. For changed, also",
    "pullRequestTitle: a Conventional Commits subject, type(scope): subject, for the commit and the",
    "pull request.",
  ].join("\n")
}

/** The agent's title, or the task's own when the agent gave none or one that is not Conventional Commits. */
export const pullRequestTitleOf = (task: Task, answer: RunOutcome): string => {
  const title = answer.pullRequestTitle
  return title !== undefined && isConventional(title) ? title : `chore: ${task.spec.title}`
}

/** Each acceptance criterion of the task with the agent's line for it: the same order (D5). */
const criteriaWithEvidence = (acceptanceCriteria: ReadonlyArray<string>, answer: RunOutcome) =>
  Arr.zipWith(acceptanceCriteria, answer.criteria, (text, line) => ({ text, ...line }))

/** The PR text: the title, and a body with the agent's summary, each criterion and what is not in the PR. */
export const pullRequestTextOf = (
  title: string,
  acceptanceCriteria: ReadonlyArray<string>,
  answer: RunOutcome,
  secretsLeftOut: ReadonlyArray<string>,
): PullRequestText => ({
  title,
  body: [
    answer.summary,
    "",
    "Acceptance criteria:",
    ...criteriaWithEvidence(acceptanceCriteria, answer).map(
      ({ text, evidence }) => `- [x] ${text}: ${evidence}`,
    ),
    ...(secretsLeftOut.length === 0
      ? []
      : ["", `Not committed, because the names look like secrets: ${secretsLeftOut.join(", ")}`]),
  ].join("\n"),
})

/** The commit of the agent's changes. `Refused`: the agent left something that git cannot commit. */
type CommitOfWork =
  | { readonly _tag: "Done"; readonly secretsLeftOut: ReadonlyArray<string> }
  | { readonly _tag: "Refused"; readonly reason: string }

const NO_FILE_CHANGED = "the answer says changed, but no file changed"

const onlySecretsChangedInWords = (secretsLeftOut: ReadonlyArray<string>) =>
  `only files that look like secrets changed, and they are not committed: ${secretsLeftOut.join(", ")}`

/**
 * What the checks say about the work of one agent turn. `NeedsRepair`: a small mistake that the agent
 * can correct in the same session.
 */
type CheckedWork =
  | { readonly _tag: "Final"; readonly outcome: AttemptOutcome }
  | {
      readonly _tag: "NeedsRepair"
      readonly problem: string
      /** More lines for the agent only, such as the output of a failed check. */
      readonly detailsForAgent: ReadonlyArray<string>
    }

/** How far code alone came with a rework of a conflict. */
type ReworkWithoutAgent =
  | { readonly _tag: "Finished"; readonly outcome: AttemptOutcome }
  | { readonly _tag: "AgentIsNeeded"; readonly failuresAfterMerge: ReadonlyArray<CommandFailure> }

const agentIsNeeded = (
  failuresAfterMerge: ReadonlyArray<CommandFailure> = [],
): ReworkWithoutAgent => ({ _tag: "AgentIsNeeded", failuresAfterMerge })

const finishedWithoutAgent = (outcome: AttemptOutcome): ReworkWithoutAgent => ({
  _tag: "Finished",
  outcome,
})

const aFileIsInConflict = (earlierWork: EarlierWork): boolean =>
  earlierWork._tag === "SentBack" &&
  earlierWork.baseBranchMerge._tag === "WaitingForCommit" &&
  earlierWork.baseBranchMerge.filesInConflict.length > 0

/** The PR text of the last attempt that was verified: the open pull request has it. */
const lastVerifiedPullRequestText = (
  history: ReadonlyArray<HistoryEntry>,
): PullRequestText | undefined =>
  history
    .flatMap((entry) =>
      entry.change.type === "task.verified" ? [entry.change.payload.pullRequest] : [],
    )
    .at(-1)

const NOTHING_TO_COMMIT: CommitOfWork = { _tag: "Done", secretsLeftOut: [] }

const decodeOutcome = Schema.decodeEffect(Schema.fromJsonString(RunOutcome))
const decodePaths = Schema.decodeUnknownEffect(Schema.Array(RepoPath))

/**
 * `TaskRunner` (docs/execution.md, "One attempt"). Per attempt: `TaskWorktrees.prepareWorktree`,
 * the default agent with `workspace-write` access in the work tree and the work tree's git env,
 * `task.started`, then one turn with `RunOutcome` as `outputSchema`, raced with a heartbeat: a
 * lost claim stops the turn (`ClaimLost`). Each update goes to the `RunLog`. Then the checks, in
 * order: the answer, the criteria, the diff against `spec.writes`. Before them, the runner commits
 * the work and pushes the branch (D4). The install command runs before the agent and the checks of
 * the project run last, when the user confirmed them (D13). A small mistake goes back to the agent once, in the same
 * session (D12). The work tree is removed and the run log
 * finished whatever the end. A task sent back for a conflict gets the base branch merged in first;
 * when nothing else is to do, no agent runs.
 * Needs `TaskWorktrees`, `Agents`, `AgentRuntime`, `RunLog`, `Git`, `ForgeApi`, `Settings`,
 * `Permissions`, `Spending`, `ProjectStateStore`, `DeviceIdentity`, `CommandsOfProjects` and
 * `ChildProcessSpawner`.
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
    const { confirmedCommandsOf } = yield* CommandsOfProjects
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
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

    const final = (outcome: AttemptOutcome): CheckedWork => ({ _tag: "Final", outcome })
    const failed = (reason: string): CheckedWork => final({ _tag: "Failed", reason })
    const needsRepair = (
      problem: string,
      detailsForAgent: ReadonlyArray<string> = [],
    ): CheckedWork => ({ _tag: "NeedsRepair", problem, detailsForAgent })

    const writeToRunLog = (project: ProjectId, task: Task, text: string) =>
      runLog.write(project, task.id, task.attempts, { _tag: "Message", text })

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

    /**
     * Runs a confirmed command in the work tree. Of the files that it makes or changes, only those
     * that `.gitignore` leaves out stay: the others would get into the commit of the agent's work.
     */
    const runCommandAndUndoItsFileChanges = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      command: ProjectCommand,
      timeLimit: Duration.Duration,
    ) =>
      Effect.gen(function* () {
        const settingsNow = yield* settings.get
        yield* writeToRunLog(project, task, `Agent OS runs \`${command}\`.`)
        const failure = yield* Effect.acquireUseRelease(
          git.newFiles(workspace.path),
          () =>
            Effect.raceFirst(
              runProjectCommand(spawner, { command, folder: workspace.path, timeLimit }),
              keepClaimAlive(project, task, settingsNow),
            ),
          (newFilesToKeep) =>
            git.undoChangesNotStaged({ worktree: workspace.path, newFilesToKeep }),
        )
        if (Option.isSome(failure)) {
          const { problem, lastLines } = failure.value
          yield* writeToRunLog(project, task, `${problem}.\n${lastLines}`)
        }
        return failure
      })

    const installDependencies = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      earlierWork: EarlierWork,
      command: ProjectCommand | undefined,
    ) =>
      Effect.gen(function* () {
        if (command === undefined) return { _tag: "NoInstallCommand" } as const
        if (aFileIsInConflict(earlierWork)) return { _tag: "ConflictIsOpen", command } as const
        const failure = yield* runCommandAndUndoItsFileChanges(
          project,
          task,
          workspace,
          command,
          LONGEST_INSTALL,
        )
        return Option.isSome(failure)
          ? ({ _tag: "InstallFailed", failure: failure.value } as const)
          : ({ _tag: "Installed", command } as const)
      })

    /** Runs every check, also after one failed: the agent gets all failures in its one repair. */
    const failuresOfChecks = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      checks: ReadonlyArray<ProjectCommand>,
    ) =>
      Effect.map(
        Effect.forEach(checks, (check) =>
          runCommandAndUndoItsFileChanges(project, task, workspace, check, LONGEST_CHECK),
        ),
        Arr.getSomes,
      )

    const checksFailed = (failures: ReadonlyArray<CommandFailure>): CheckedWork =>
      needsRepair(
        `the checks failed: ${failures.map(({ problem }) => problem).join("; ")}`,
        failures.flatMap(commandFailurePrompt),
      )

    /** What the agent's answer says about the work, when it is not good. */
    const problemInAnswer = (task: Task, answer: RunOutcome): CheckedWork | undefined => {
      if (answer.outcome === "failed") return failed(`the agent gave up: ${answer.summary}`)
      const { acceptanceCriteria } = task.spec
      if (answer.criteria.length !== acceptanceCriteria.length) {
        return needsRepair(
          `the answer has ${answer.criteria.length} criteria lines, the task has ${acceptanceCriteria.length}`,
        )
      }
      const unmetCriteria = criteriaWithEvidence(acceptanceCriteria, answer).filter(
        ({ met }) => !met,
      )
      return unmetCriteria.length === 0
        ? undefined
        : failed(
            `criteria not met: ${unmetCriteria.map(({ text, evidence }) => `${text} (${evidence})`).join("; ")}`,
          )
    }

    const commitWork = (workspace: TaskWorktree, message: string) => {
      const refused = ({ reason }: { readonly reason: string }): Effect.Effect<CommitOfWork> =>
        Effect.succeed({ _tag: "Refused", reason })
      return git.commitAllChanges({ worktree: workspace.path, message }).pipe(
        Effect.map(({ secretsLeftOut }): CommitOfWork => ({ _tag: "Done", secretsLeftOut })),
        Effect.catchTags({ ConflictNotResolved: refused, FolderHoldsRepositories: refused }),
      )
    }

    /** Puts the commits on the task's branch in the forge. Gives why the forge refused, if it did. */
    const pushCommits = (workspace: TaskWorktree) =>
      Effect.gen(function* () {
        yield* git.push({
          repo: workspace.path,
          url: workspace.cloneUrl,
          refspecs: [`HEAD:refs/heads/${workspace.branch}`],
          auth: yield* forge.gitAuth,
          gitHooks: "Skip",
        })
        return undefined
      }).pipe(
        Effect.catchTag("PushRejected", () =>
          Effect.succeed(`the forge refused the push to ${workspace.branch}`),
        ),
      )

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
          ? final({ _tag: "Conflict", paths: pathsHeldByOtherTasks.value })
          : undefined
      })

    /** For a conflict: merges the base branch into the work, and does not commit. */
    const mergeBaseBranchForConflict = (workspace: TaskWorktree, earlierWork: EarlierWork) =>
      Effect.gen(function* () {
        if (earlierWork._tag !== "SentBack" || earlierWork.request.reason !== "conflict") {
          return earlierWork
        }
        const latestBaseCommit = yield* fetchBaseBranch(workspace)
        const { filesInConflict } = yield* git.mergeWithoutCommit({
          worktree: workspace.path,
          commit: latestBaseCommit,
        })
        const baseBranchMerge: BaseBranchMerge = (yield* git.mergeWasStarted(workspace.path))
          ? { _tag: "WaitingForCommit", filesInConflict }
          : { _tag: "Committed" }
        return { ...earlierWork, baseBranchMerge }
      })

    const fetchBaseBranch = (workspace: TaskWorktree) =>
      Effect.gen(function* () {
        return yield* git.fetch({
          repo: workspace.path,
          url: workspace.cloneUrl,
          branch: workspace.baseBranch,
          auth: yield* forge.gitAuth,
        })
      })

    /**
     * Where the task's work starts on the base branch as the forge has it now. A rework of a
     * conflict merges the base branch in; the diff from the old fork point would then hold the
     * base branch's changes too.
     */
    const forkPointFromBaseBranchNow = (workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const latestBaseCommit = yield* fetchBaseBranch(workspace)
        return yield* git.mergeBase(workspace.path, latestBaseCommit, "HEAD")
      })

    /** Commits and pushes the work, then checks it. A failed check is a `CheckedWork`, not an error. */
    const commitPushAndCheckAgentWork = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      checks: ReadonlyArray<ProjectCommand>,
      answer: RunOutcome,
    ) =>
      Effect.gen(function* () {
        const title = pullRequestTitleOf(task, answer)
        const answerProblem = problemInAnswer(task, answer)
        const commit =
          answer.outcome === "no-change" ? NOTHING_TO_COMMIT : yield* commitWork(workspace, title)
        if (commit._tag === "Refused") return answerProblem ?? needsRepair(commit.reason)
        const commitWhereBranchStarted = yield* forkPointFromBaseBranchNow(workspace)
        const commits = yield* git.log(workspace.path, commitWhereBranchStarted)
        const changedPaths = yield* git.diffNames(workspace.path, commitWhereBranchStarted)
        // Before the answer is checked: after a failure the next attempt goes on from this work.
        const pushProblem = commits.length === 0 ? undefined : yield* pushCommits(workspace)
        if (answerProblem !== undefined) return answerProblem
        if (pushProblem !== undefined) return failed(pushProblem)
        if (answer.outcome === "no-change") {
          return changedPaths.length === 0 && (yield* git.isClean(workspace.path))
            ? final({ _tag: "NoChange", reason: answer.summary })
            : needsRepair("the answer says no change, but files changed")
        }
        const headCommit = commits.at(-1)
        if (headCommit === undefined || changedPaths.length === 0) {
          // Not sent back when only secrets changed: the agent could rename them to get them in.
          return commit.secretsLeftOut.length === 0
            ? needsRepair(NO_FILE_CHANGED)
            : failed(onlySecretsChangedInWords(commit.secretsLeftOut))
        }
        const footprintProblem = yield* checkChangedPathsAreAllowed(project, task, changedPaths)
        if (footprintProblem !== undefined) return footprintProblem
        const failures = yield* failuresOfChecks(project, task, workspace, checks)
        if (failures.length > 0) return checksFailed(failures)
        return final({
          _tag: "Verified",
          branch: workspace.branch,
          head: headCommit.sha,
          pullRequest: pullRequestTextOf(
            title,
            task.spec.acceptanceCriteria,
            answer,
            commit.secretsLeftOut,
          ),
        })
      })

    /**
     * Ends a rework with no agent: the conflict was the only problem, the merge of the base branch
     * has none, no agent worked on the branch since, and the checks pass.
     */
    const finishConflictReworkWithoutAgent = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      earlierWork: EarlierWork,
      install: InstallResult,
      checks: ReadonlyArray<ProjectCommand>,
    ) =>
      Effect.gen(function* () {
        const onlyTheMergeIsLeftToCommit =
          earlierWork._tag === "SentBack" &&
          earlierWork.request.details === MERGE_CONFLICT_DETAILS &&
          !earlierWork.anAttemptStartedSinceThen &&
          (earlierWork.baseBranchMerge._tag === "Committed" ||
            earlierWork.baseBranchMerge.filesInConflict.length === 0)
        if (!onlyTheMergeIsLeftToCommit || install._tag === "InstallFailed") return agentIsNeeded()
        const pullRequest = lastVerifiedPullRequestText(yield* store.history(project, task.id))
        if (pullRequest === undefined) return agentIsNeeded()
        const commit = yield* commitWork(workspace, `chore: merge ${workspace.baseBranch}`)
        if (commit._tag === "Refused") return agentIsNeeded()
        const commitWhereBranchStarted = yield* forkPointFromBaseBranchNow(workspace)
        const headCommit = (yield* git.log(workspace.path, commitWhereBranchStarted)).at(-1)
        const changedPaths = yield* git.diffNames(workspace.path, commitWhereBranchStarted)
        // The base branch has all of the work already: the agent says what to do with the task.
        if (headCommit === undefined || changedPaths.length === 0) return agentIsNeeded()
        const failuresAfterMerge = yield* failuresOfChecks(project, task, workspace, checks)
        if (failuresAfterMerge.length > 0) return agentIsNeeded(failuresAfterMerge)
        yield* markTaskAsStarted(project, task)
        yield* writeToRunLog(
          project,
          task,
          `Agent OS merged ${workspace.baseBranch} with no conflict. No agent was needed.`,
        )
        const pushProblem = yield* pushCommits(workspace)
        if (pushProblem !== undefined)
          return finishedWithoutAgent({ _tag: "Failed", reason: pushProblem })
        const footprintProblem = yield* checkChangedPathsAreAllowed(project, task, changedPaths)
        if (footprintProblem?._tag === "Final")
          return finishedWithoutAgent(footprintProblem.outcome)
        return finishedWithoutAgent({
          _tag: "Verified",
          branch: workspace.branch,
          head: headCommit.sha,
          pullRequest,
        })
      })

    /**
     * Puts the work of an attempt that stopped before its end on the branch, so that the next one
     * goes on from it. A merge that was not ended stays out: its files can have conflict marks.
     */
    const keepUnfinishedWork = (task: Task, workspace: TaskWorktree) =>
      Effect.gen(function* () {
        if (yield* git.mergeWasStarted(workspace.path)) return
        const commit = yield* commitWork(workspace, `chore: unfinished work on ${task.spec.title}`)
        if (commit._tag === "Refused") return yield* Effect.logWarning(commit.reason)
        const commits = yield* git.log(workspace.path, workspace.base)
        const pushProblem = commits.length === 0 ? undefined : yield* pushCommits(workspace)
        if (pushProblem !== undefined) yield* Effect.logWarning(pushProblem)
      }).pipe(
        Effect.timeout(TIME_TO_KEEP_UNFINISHED_WORK),
        Effect.catch((error) => Effect.logWarning("unfinished work not kept", error)),
      )

    /** Another device or attempt has the task now: its branch is not ours any more. */
    const claimWasLost = (cause: Cause.Cause<AttemptError | AttemptTokenLimitReached>) =>
      cause.reasons.some((reason) => reason._tag === "Fail" && reason.error._tag === "ClaimLost")

    /** The JSON text of the agent's answer, from the turn's end. */
    const answerTextOf = (updates: ReadonlyArray<AgentUpdate>) =>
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
        return lastTurnEndedUpdate.result ?? ""
      })

    const readRunOutcome = (answerText: string) =>
      decodeOutcome(answerText).pipe(
        Effect.mapError(
          (error) =>
            new AgentProtocolError({ reason: `the answer is not a run outcome: ${error.message}` }),
        ),
      )

    const readEarlierWork = (project: ProjectId, task: Task, workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const history = yield* store.history(project, task.id)
        const commitsOnBranch = yield* git.log(workspace.path, workspace.base)
        return earlierWorkOf(task, history, commitsOnBranch.length)
      })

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

    const markTaskAsStarted = (project: ProjectId, task: Task) =>
      store.applyChange(
        project,
        { type: "task.started", payload: { task: task.id, attempt: task.attempts } },
        actor,
      )

    /** Opens the agent's session in the work tree and marks the task as started. */
    const startAgentSession = (project: ProjectId, task: Task, workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const agent = yield* agents.default
        const work = yield* workForModelOf(project, task)
        const requirement = yield* store.requirement(project, task.requirementId).pipe(
          // A task is planned from its requirement, and a requirement row is never deleted.
          Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
        )
        const tokenLimit = (yield* settings.get)["execution.attemptTokenLimit"]
        const tokenLimitWasReached = yield* Deferred.make<never, AttemptTokenLimitReached>()
        const recordRun = yield* spending.recorderForNewRun({
          project,
          agent: agent.name,
          work: {
            _tag: "TaskAttempt",
            requirement: task.requirementId,
            task: task.id,
            attempt: task.attempts,
          },
        })
        const session = yield* openSession({
          launch: agent.launch,
          cwd: workspace.path,
          access: "workspace-write",
          env: workspace.env,
          recordUsage: (usage, modelInUse) =>
            recordRun(usage, modelInUse).pipe(
              Effect.andThen(
                tokenLimit !== "noLimit" && attemptTokenLimitIsReached(tokenLimit, usage)
                  ? Deferred.fail(
                      tokenLimitWasReached,
                      new AttemptTokenLimitReached({ limit: tokenLimit }),
                    )
                  : Effect.void,
              ),
            ),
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
        yield* markTaskAsStarted(project, task)
        return {
          session,
          stopWhenTokenLimitIsReached: Deferred.await(tokenLimitWasReached),
        }
      })

    /** One agent turn, raced with the heartbeat; each update to the run log. Gives the answer. */
    const runAgentTurn = (
      project: ProjectId,
      task: Task,
      { session, stopWhenTokenLimitIsReached }: AgentSessionOfAttempt,
      prompt: string,
    ) =>
      Effect.gen(function* () {
        const updates = session
          .prompt(prompt, { outputSchema: jsonSchemaOf(RunOutcome) })
          .pipe(Stream.tap((update) => runLog.write(project, task.id, task.attempts, update)))
        const allUpdates = yield* Effect.raceFirst(
          Stream.runCollect(updates),
          Effect.raceFirst(
            keepClaimAlive(project, task, yield* settings.get),
            stopWhenTokenLimitIsReached,
          ),
        )
        return yield* answerTextOf(allUpdates)
      })

    /** The agent works; a small mistake goes back to it once, in the same session. */
    const runAgentAndCheckItsWork = (
      project: ProjectId,
      task: Task,
      workspace: TaskWorktree,
      earlierWork: EarlierWork,
      commands: CommandsOfAttempt,
    ) =>
      Effect.gen(function* () {
        const sessionOfAttempt = yield* startAgentSession(project, task, workspace)
        const runTurn = (prompt: string) => runAgentTurn(project, task, sessionOfAttempt, prompt)
        const checkWork = (answer: RunOutcome) =>
          commitPushAndCheckAgentWork(project, task, workspace, commands.checks, answer)

        const firstAnswer = yield* runTurn(attemptPrompt(task, workspace, earlierWork, commands))
        const firstCheck = yield* readRunOutcome(firstAnswer).pipe(
          Effect.matchEffect({
            onFailure: ({ reason }) => Effect.succeed(needsRepair(reason)),
            onSuccess: checkWork,
          }),
        )
        if (firstCheck._tag === "Final") return firstCheck.outcome
        yield* Effect.logInfo(`The agent repairs its work: ${firstCheck.problem}`)
        const answerAfterRepair = yield* runTurn(
          repairPrompt(firstCheck.problem, firstCheck.detailsForAgent),
        )
        const checkAfterRepair = yield* checkWork(yield* readRunOutcome(answerAfterRepair))
        return checkAfterRepair._tag === "Final"
          ? checkAfterRepair.outcome
          : ({ _tag: "Failed", reason: checkAfterRepair.problem } as const)
      })

    const noteWhenTheMergeIsCommitted = (workspace: TaskWorktree, earlierWork: EarlierWork) =>
      Effect.gen(function* () {
        if (earlierWork._tag !== "SentBack" || (yield* git.mergeWasStarted(workspace.path))) {
          return earlierWork
        }
        return { ...earlierWork, baseBranchMerge: { _tag: "Committed" } as const }
      })

    /** The work of one attempt in its work tree: by an agent, when code cannot do it alone. */
    const getAttemptOutcome = (project: ProjectId, task: Task, workspace: TaskWorktree) =>
      Effect.gen(function* () {
        const earlierWork = yield* mergeBaseBranchForConflict(
          workspace,
          yield* readEarlierWork(project, task, workspace),
        )
        const { install: installCommand, checks } = Option.getOrElse(
          yield* confirmedCommandsOf(project),
          () => NO_COMMANDS,
        )
        const install = yield* installDependencies(
          project,
          task,
          workspace,
          earlierWork,
          installCommand,
        )
        const rework = yield* finishConflictReworkWithoutAgent(
          project,
          task,
          workspace,
          earlierWork,
          install,
          checks,
        )
        if (rework._tag === "Finished") return rework.outcome
        // The no-agent path can have committed the merge before it saw that an agent is needed.
        const workNow = yield* noteWhenTheMergeIsCommitted(workspace, earlierWork)
        return yield* runAgentAndCheckItsWork(project, task, workspace, workNow, {
          install,
          checks,
          failuresAfterMerge: rework.failuresAfterMerge,
        })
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
          return yield* getAttemptOutcome(project, task, workspace).pipe(
            Effect.scoped,
            // After the scope: the agent has stopped, so no file changes under the commit.
            Effect.onError((cause) =>
              claimWasLost(cause) ? Effect.void : keepUnfinishedWork(task, workspace),
            ),
            Effect.catchTag("AttemptTokenLimitReached", ({ limit }) =>
              Effect.succeed(failedBecauseOfTokenLimit(limit)),
            ),
            Effect.ensuring(finishRunLogAndRemoveWorkspace),
          )
        }),
    })
  }),
)
