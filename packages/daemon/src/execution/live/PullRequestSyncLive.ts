import {
  type Actor,
  type Change,
  MAX_REWORK_ROUNDS,
  type MergeMode,
  mergeProblems,
  nextReviewStep,
  type ProjectId,
  ProjectNotFound,
  type PullRequestFacts,
  type PullRequestText,
  type ReworkRequest,
  type Task,
  type TaskPr,
} from "@agent-os/domain"
import { Effect, Layer, Option } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApi, type RepoRef } from "../../forge/index.ts"
import { Permissions } from "../../permission/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { PullRequestSync, type PullRequestSyncReport } from "../PullRequestSync.ts"
import { TaskWorktrees } from "../TaskWorktrees.ts"
import { taskBranch } from "./TaskWorktreesLive.ts"

const NOTHING_DONE: PullRequestSyncReport = {
  linkedPullRequests: 0,
  mergedPullRequests: 0,
  completedTasks: 0,
  updatedPullRequestBranches: 0,
  tasksSentBackToAgent: 0,
  failedTasks: 0,
  closedPullRequests: 0,
}

type ReportCount = keyof PullRequestSyncReport

const NO_COUNT: ReadonlyArray<ReportCount> = []

/** Where the PRs of one project are: the forge repo and the base branch. */
interface ProjectForge {
  readonly repo: RepoRef
  readonly baseBranch: string
}

const projectForgeOf = (record: ProjectRecord): ProjectForge => ({
  repo: { owner: record.forge.owner, name: record.forge.name },
  baseBranch: record.forge.branch,
})

/** After a retry the rework rounds start at 0 again; a task sent back since then has its PR open. */
const isRetriedAndNotSentBackSince = (task: Task): boolean =>
  task.attemptsBeforeLastRetry > 0 && task.reworkRounds === 0

/**
 * The PR text of a verified task. A task verified before `task.verified` carried the text has
 * none: its title stands in.
 */
const pullRequestTextOf = (task: Task): PullRequestText =>
  task.pullRequestText ?? { title: task.spec.title, body: "" }

/**
 * `PullRequestSync` on the forge (`ForgeApi`) and the Core state (docs/review.md).
 * Each `syncPullRequests` lists the tasks of the project and does at most one step for each, on the
 * task as it is right before the step: open a PR for a `verified` task, act on the PR of an
 * `in_review` task as `nextReviewStep` says, or close the PR of a `discarded` task. A forge error stops the round; the review machine tries again later.
 */
export const PullRequestSyncLive = Layer.effect(
  PullRequestSync,
  Effect.gen(function* () {
    const store = yield* ProjectStateStore
    const forge = yield* ForgeApi
    const registry = yield* ProjectRegistry
    const settings = yield* Settings
    const permissions = yield* Permissions
    const workspaces = yield* TaskWorktrees
    const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }

    const projectRecordOf = (project: ProjectId) =>
      Effect.flatMap(registry.list, (all) => {
        const found = all.find((listed) => listed.record.id === project)
        return found === undefined
          ? Effect.fail(new ProjectNotFound({ project }))
          : Effect.succeed(found.record)
      })

    const apply = (project: ProjectId, change: Change) => store.applyChange(project, change, actor)

    /** The task as the store has it now: a change of its requirement can discard it any time. */
    const readTaskAgain = (project: ProjectId, task: Task) =>
      store.task(project, task.id).pipe(Effect.catchTag("TaskNotFound", (e) => Effect.die(e)))

    /** Why the task was discarded, for the PR comment. */
    const discardReasonOf = (project: ProjectId, task: Task) =>
      store.requirement(project, task.requirementId).pipe(
        Effect.map((requirement) =>
          requirement.replacedBy === undefined
            ? `Agent OS discarded this task: requirement ${requirement.id} was cancelled.`
            : `Agent OS discarded this task: requirement ${requirement.id} was replaced by ${requirement.replacedBy}.`,
        ),
        Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
      )

    const closePullRequestOfDiscardedTaskOnForge = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
      number: TaskPr["number"],
    ) =>
      Effect.flatMap(discardReasonOf(project, task), (comment) =>
        forge.closePullRequest(projectForge.repo, { number, comment }),
      )

    /**
     * Links the PR in one transaction with a fresh read of the task, so a discard cannot land
     * between the read and the link.
     */
    const linkPullRequestUnlessTaskWasDiscarded = (
      project: ProjectId,
      task: Task,
      pullRequest: TaskPr,
    ) =>
      store.transaction(
        Effect.gen(function* () {
          if ((yield* readTaskAgain(project, task)).status === "discarded") {
            return "TaskWasDiscarded" as const
          }
          yield* apply(project, {
            type: "pr.linked",
            payload: { task: task.id, pr: pullRequest.number, url: pullRequest.url },
          })
          return "PullRequestLinked" as const
        }),
      )

    /**
     * Finds the PR on the task branch, or opens one, then links it (no outbox). A task discarded
     * while its PR opened takes no link: its PR closes here, as no later round would see it.
     */
    const openPullRequestForVerifiedTask = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
    ) =>
      Effect.gen(function* () {
        const branches = { base: projectForge.baseBranch, branch: taskBranch(task.id) }
        const found = yield* forge.findPullRequestByBranch(projectForge.repo, branches)
        const pullRequest = Option.isSome(found)
          ? found.value
          : yield* forge.openPullRequest(projectForge.repo, {
              ...branches,
              text: pullRequestTextOf(task),
            })
        const linked = yield* linkPullRequestUnlessTaskWasDiscarded(project, task, pullRequest)
        if (linked === "PullRequestLinked") return ["linkedPullRequests"] as const
        yield* closePullRequestOfDiscardedTaskOnForge(
          project,
          projectForge,
          task,
          pullRequest.number,
        )
        return ["closedPullRequests"] as const
      })

    const factsOfPullRequest = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
      pr: TaskPr,
    ) =>
      Effect.gen(function* () {
        const fromForge = yield* forge.readPullRequestFacts(projectForge.repo, {
          number: pr.number,
          branch: taskBranch(task.id),
        })
        const openDiscussions = (yield* store.openDiscussions(project))
          .filter((discussion) => discussion.blocks.includes(task.id))
          .map((discussion) => discussion.id)
        return { ...fromForge, openDiscussions } satisfies PullRequestFacts
      })

    /**
     * A branch left behind is harmless and the task has ended already, so an error here is only
     * logged: it must not stop the round.
     */
    const deleteBranchOfEndedTask = (project: ProjectId, task: Task) =>
      workspaces.deleteTaskBranch(project, task.id).pipe(
        Effect.tapError((error) =>
          Effect.logWarning(`branch of ended task ${task.id} not deleted: ${error._tag}`),
        ),
        Effect.ignore,
      )

    /**
     * `task.done` in one transaction with a fresh read of the task. A task discarded since its
     * facts were read stays discarded: the next round applies `pr.closed` for its merged PR.
     */
    const completeMergedTask = (project: ProjectId, task: Task, mergeCommit: string) =>
      Effect.gen(function* () {
        const completed = yield* store.transaction(
          Effect.gen(function* () {
            if ((yield* readTaskAgain(project, task)).status === "discarded") return false
            yield* apply(project, {
              type: "task.done",
              payload: { task: task.id, result: { kind: "merged", commit: mergeCommit } },
            })
            return true
          }),
        )
        if (!completed) {
          yield* Effect.logWarning(`PR of task ${task.id} merged after the task was discarded`)
          return NO_COUNT
        }
        yield* deleteBranchOfEndedTask(project, task)
        return ["completedTasks"] as const
      })

    const failTask = (project: ProjectId, task: Task, note: string) =>
      Effect.as(apply(project, { type: "task.failed", payload: { task: task.id, note } }), [
        "failedTasks" as const,
      ])

    /** The logs only help the agent: when the forge cannot give them, the task goes back without. */
    const readFailedCheckLogs = (projectForge: ProjectForge, facts: PullRequestFacts) => {
      const checks = facts.requiredChecks
        .filter((check) => check.state === "failure")
        .map((check) => check.name)
      if (checks.length === 0) return Effect.succeed([])
      return forge
        .readLogsOfFailedChecks(projectForge.repo, { commit: facts.pullRequestHead, checks })
        .pipe(
          Effect.catch((error) =>
            Effect.as(Effect.logWarning("logs of failed checks not read", error), []),
          ),
        )
    }

    /** One transaction with a fresh read: the user can discard the task while the logs are read. */
    const sendTaskBackUnlessItLeftReview = (
      project: ProjectId,
      task: Task,
      request: ReworkRequest,
    ) =>
      store.transaction(
        Effect.gen(function* () {
          if ((yield* readTaskAgain(project, task)).status !== "in_review") return NO_COUNT
          yield* apply(project, {
            type: "task.rework.needed",
            payload: { task: task.id, ...request },
          })
          return ["tasksSentBackToAgent"] as const
        }),
      )

    /** Sends the task back to the agent, or fails it after `MAX_REWORK_ROUNDS` (R7). */
    const sendTaskBackOrFailIt = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
      facts: PullRequestFacts,
      request: ReworkRequest,
    ) =>
      task.reworkRounds >= MAX_REWORK_ROUNDS
        ? failTask(
            project,
            task,
            `sent back to the agent ${task.reworkRounds} times; still ${request.reason}: ${request.details}`,
          )
        : Effect.gen(function* () {
            const failedCheckLogs = yield* readFailedCheckLogs(projectForge, facts)
            return yield* sendTaskBackUnlessItLeftReview(project, task, {
              reason: request.reason,
              details: request.details,
              ...(failedCheckLogs.length === 0 ? {} : { failedCheckLogs }),
            })
          })

    /** Merges with the PR head that was checked, then reads the merge commit back. */
    const mergeAndCompleteTask = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
      facts: PullRequestFacts,
    ) =>
      Effect.gen(function* () {
        // Read again: reading the facts took a forge call, and a discard may have landed in it.
        // The merge call itself stays a short window: a discard in it leaves merged code of a
        // discarded task on the base branch, and completeMergedTask leaves the task discarded.
        if ((yield* readTaskAgain(project, task)).status !== "in_review") return NO_COUNT
        yield* forge.squashMergePullRequest(projectForge.repo, {
          number: facts.number,
          expectedHead: facts.pullRequestHead,
          text: pullRequestTextOf(task),
        })
        const factsAfterMerge = yield* forge.readPullRequestFacts(projectForge.repo, {
          number: facts.number,
          branch: taskBranch(task.id),
        })
        if (factsAfterMerge.state !== "merged" || factsAfterMerge.mergeCommit === undefined) {
          return ["mergedPullRequests"] as const
        }
        return [
          "mergedPullRequests" as const,
          ...(yield* completeMergedTask(project, task, factsAfterMerge.mergeCommit)),
        ]
      })

    /** One step for the PR of an `in_review` task; gives what it counts in the report. */
    const reviewPullRequestOfTask = (
      project: ProjectId,
      projectForge: ProjectForge,
      mergeMode: MergeMode,
      task: Task,
      pr: TaskPr,
    ) =>
      Effect.gen(function* () {
        const facts = yield* factsOfPullRequest(project, projectForge, task, pr)
        if (facts.state === "merged") {
          if (facts.mergeCommit === undefined) return NO_COUNT
          return yield* completeMergedTask(project, task, facts.mergeCommit)
        }
        const nextStep = nextReviewStep(mergeProblems(facts), mergeMode)
        switch (nextStep._tag) {
          case "FailTask":
            return yield* failTask(project, task, nextStep.note)
          case "SendTaskBackToAgent":
            return yield* sendTaskBackOrFailIt(project, projectForge, task, facts, nextStep)
          case "UpdatePullRequestBranch":
            yield* forge.rebasePullRequestBranchOnBase(projectForge.repo, facts.number)
            return ["updatedPullRequestBranches"] as const
          case "MergePullRequest":
            return yield* mergeAndCompleteTask(project, projectForge, task, facts)
          case "WaitForChange":
            return NO_COUNT
        }
      })

    /**
     * The PR of a discarded task closes with no merge (C5). A person may have closed or merged
     * it already: then only `pr.closed` is applied. The forge branch stays.
     */
    const closePullRequestOfDiscardedTask = (
      project: ProjectId,
      projectForge: ProjectForge,
      task: Task,
      pr: TaskPr,
    ) =>
      Effect.gen(function* () {
        const facts = yield* forge.readPullRequestFacts(projectForge.repo, {
          number: pr.number,
          branch: taskBranch(task.id),
        })
        if (facts.state === "open") {
          yield* closePullRequestOfDiscardedTaskOnForge(project, projectForge, task, pr.number)
        }
        yield* apply(project, { type: "pr.closed", payload: { task: task.id } })
        yield* deleteBranchOfEndedTask(project, task)
        return ["closedPullRequests"] as const
      })

    /** The one step for a task: by its status. Other statuses have nothing on the forge. */
    const syncPullRequestOfTask = (
      project: ProjectId,
      projectForge: ProjectForge,
      mergeMode: MergeMode,
      task: Task,
    ) => {
      if (task.status === "verified")
        return openPullRequestForVerifiedTask(project, projectForge, task)
      if (task.status === "in_review" && task.pr !== undefined) {
        return reviewPullRequestOfTask(project, projectForge, mergeMode, task, task.pr)
      }
      if (task.status === "discarded" && task.pr !== undefined && task.pr.closedAt === undefined) {
        return closePullRequestOfDiscardedTask(project, projectForge, task, task.pr)
      }
      return Effect.succeed(NO_COUNT)
    }

    /** Careful: the user merges each PR. The other levels follow the device setting. */
    const mergeModeOfProject = (project: ProjectId) =>
      Effect.gen(function* () {
        const autonomy = yield* permissions.autonomyOf(project)
        if (autonomy === "Careful") return "manual" as const
        return (yield* settings.get)["review.merge"]
      })

    const syncPullRequestsOfProject = (project: ProjectId) =>
      Effect.gen(function* () {
        const record = yield* projectRecordOf(project)
        if (record.forge.pushedAt === undefined) return NOTHING_DONE
        const projectForge = projectForgeOf(record)
        const mergeMode = yield* mergeModeOfProject(project)
        const report: Record<ReportCount, number> = { ...NOTHING_DONE }
        for (const listed of yield* store.tasks(project)) {
          const task = yield* readTaskAgain(project, listed)
          for (const count of yield* syncPullRequestOfTask(
            project,
            projectForge,
            mergeMode,
            task,
          )) {
            report[count] += 1
          }
        }
        return report satisfies PullRequestSyncReport
      })

    const reopenPullRequestOfRetriedTask = (project: ProjectId, task: Task) =>
      Effect.gen(function* () {
        if (task.pr === undefined || !isRetriedAndNotSentBackSince(task)) return
        const { repo } = projectForgeOf(yield* projectRecordOf(project))
        const facts = yield* forge.readPullRequestFacts(repo, {
          number: task.pr.number,
          branch: taskBranch(task.id),
        })
        if (facts.state === "closed") yield* forge.reopenPullRequest(repo, task.pr.number)
      })

    return PullRequestSync.of({ syncPullRequestsOfProject, reopenPullRequestOfRetriedTask })
  }),
)
