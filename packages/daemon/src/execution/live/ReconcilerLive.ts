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
import { type ProjectRecord, ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { type ReconcileReport, Reconciler } from "../Reconciler.ts"
import { Workspaces } from "../Workspaces.ts"
import { taskBranch } from "./WorkspacesLive.ts"

const NOTHING_DONE: ReconcileReport = {
  linkedPullRequests: 0,
  mergedPullRequests: 0,
  completedTasks: 0,
  updatedPullRequestBranches: 0,
  tasksSentBackToAgent: 0,
  failedTasks: 0,
  closedPullRequests: 0,
}

type ReportCount = keyof ReconcileReport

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

/**
 * The PR text of a verified task. A task verified before `task.verified` carried the text has
 * none: its title stands in.
 */
const pullRequestTextOf = (task: Task): PullRequestText =>
  task.pullRequestText ?? { title: task.spec.title, body: "" }

/**
 * `Reconciler` on the forge (`ForgeApi`) and the Core state (docs/review.md).
 * Each `reconcile` reads the tasks of the project once and does at most one step for each:
 * open a PR for a `verified` task, or act on the PR of an `in_review` task as `nextReviewStep`
 * says. A forge error stops the round; the review machine tries again later.
 */
export const ReconcilerLive = Layer.effect(
  Reconciler,
  Effect.gen(function* () {
    const store = yield* ProjectStateStore
    const forge = yield* ForgeApi
    const registry = yield* ProjectRegistry
    const settings = yield* Settings
    const workspaces = yield* Workspaces
    const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }

    const projectRecordOf = (project: ProjectId) =>
      Effect.flatMap(registry.list, (all) => {
        const found = all.find((listed) => listed.record.id === project)
        return found === undefined
          ? Effect.fail(new ProjectNotFound({ project }))
          : Effect.succeed(found.record)
      })

    const apply = (project: ProjectId, change: Change) => store.apply(project, change, actor)

    const linkPullRequest = (project: ProjectId, task: Task, pullRequest: TaskPr) =>
      apply(project, {
        type: "pr.linked",
        payload: { task: task.id, pr: pullRequest.number, url: pullRequest.url },
      })

    /** Finds the PR on the task branch, or opens one, then links it (no outbox). */
    const openPullRequestForVerifiedTask = (project: ProjectId, where: ProjectForge, task: Task) =>
      Effect.gen(function* () {
        const branches = { base: where.baseBranch, branch: taskBranch(task.id) }
        const found = yield* forge.findPullRequestByBranch(where.repo, branches)
        const pullRequest = Option.isSome(found)
          ? found.value
          : yield* forge.openPullRequest(where.repo, {
              ...branches,
              text: pullRequestTextOf(task),
            })
        yield* linkPullRequest(project, task, pullRequest)
        return ["linkedPullRequests"] as const
      })

    const factsOfPullRequest = (project: ProjectId, where: ProjectForge, task: Task, pr: TaskPr) =>
      Effect.gen(function* () {
        const fromForge = yield* forge.readPullRequestFacts(where.repo, {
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

    const completeMergedTask = (project: ProjectId, task: Task, mergeCommit: string) =>
      Effect.gen(function* () {
        yield* apply(project, {
          type: "task.done",
          payload: { task: task.id, result: { kind: "merged", commit: mergeCommit } },
        })
        yield* deleteBranchOfEndedTask(project, task)
      })

    const failTask = (project: ProjectId, task: Task, note: string) =>
      Effect.as(apply(project, { type: "task.failed", payload: { task: task.id, note } }), [
        "failedTasks" as const,
      ])

    /** Sends the task back to the agent, or fails it after `MAX_REWORK_ROUNDS` (R7). */
    const sendTaskBackOrFailIt = (project: ProjectId, task: Task, request: ReworkRequest) =>
      task.reworkRounds >= MAX_REWORK_ROUNDS
        ? failTask(
            project,
            task,
            `sent back to the agent ${task.reworkRounds} times; still ${request.reason}: ${request.details}`,
          )
        : Effect.as(
            apply(project, { type: "task.rework.needed", payload: { task: task.id, ...request } }),
            ["tasksSentBackToAgent" as const],
          )

    /** Merges with the PR head that was checked, then reads the merge commit back. */
    const mergeAndCompleteTask = (
      project: ProjectId,
      where: ProjectForge,
      task: Task,
      facts: PullRequestFacts,
    ) =>
      Effect.gen(function* () {
        yield* forge.squashMergePullRequest(where.repo, {
          number: facts.number,
          expectedHead: facts.pullRequestHead,
          text: pullRequestTextOf(task),
        })
        const after = yield* forge.readPullRequestFacts(where.repo, {
          number: facts.number,
          branch: taskBranch(task.id),
        })
        if (after.state !== "merged" || after.mergeCommit === undefined) {
          return ["mergedPullRequests"] as const
        }
        yield* completeMergedTask(project, task, after.mergeCommit)
        return ["mergedPullRequests", "completedTasks"] as const
      })

    /** One step for the PR of an `in_review` task; gives what it counts in the report. */
    const reviewPullRequestOfTask = (
      project: ProjectId,
      where: ProjectForge,
      mergeMode: MergeMode,
      task: Task,
      pr: TaskPr,
    ) =>
      Effect.gen(function* () {
        const facts = yield* factsOfPullRequest(project, where, task, pr)
        if (facts.state === "merged") {
          if (facts.mergeCommit === undefined) return NO_COUNT
          yield* completeMergedTask(project, task, facts.mergeCommit)
          return ["completedTasks"] as const
        }
        const step = nextReviewStep(mergeProblems(facts), mergeMode)
        switch (step._tag) {
          case "FailTask":
            return yield* failTask(project, task, step.note)
          case "SendTaskBackToAgent":
            return yield* sendTaskBackOrFailIt(project, task, step)
          case "UpdatePullRequestBranch":
            yield* forge.rebasePullRequestBranchOnBase(where.repo, facts.number)
            return ["updatedPullRequestBranches"] as const
          case "MergePullRequest":
            return yield* mergeAndCompleteTask(project, where, task, facts)
          case "WaitForChange":
            return NO_COUNT
        }
      })

    /** Why the task was discarded, for the PR comment. */
    const discardReasonOf = (project: ProjectId, task: Task) =>
      Effect.map(store.requirement(project, task.requirementId), (requirement) =>
        requirement.replacedBy === undefined
          ? `Agent OS discarded this task: requirement ${requirement.id} was cancelled.`
          : `Agent OS discarded this task: requirement ${requirement.id} was replaced by ${requirement.replacedBy}.`,
      )

    /**
     * The PR of a discarded task closes with no merge (C5). A person may have closed or merged
     * it already: then only `pr.closed` is applied. The forge branch stays.
     */
    const closePullRequestOfDiscardedTask = (
      project: ProjectId,
      where: ProjectForge,
      task: Task,
      pr: TaskPr,
    ) =>
      Effect.gen(function* () {
        const facts = yield* forge.readPullRequestFacts(where.repo, {
          number: pr.number,
          branch: taskBranch(task.id),
        })
        if (facts.state === "open") {
          const comment = yield* discardReasonOf(project, task).pipe(
            Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
          )
          yield* forge.closePullRequest(where.repo, { number: pr.number, comment })
        }
        yield* apply(project, { type: "pr.closed", payload: { task: task.id } })
        yield* deleteBranchOfEndedTask(project, task)
        return ["closedPullRequests"] as const
      })

    /** The one step for a task: by its status. Other statuses have nothing on the forge. */
    const stepForTask = (
      project: ProjectId,
      where: ProjectForge,
      mergeMode: MergeMode,
      task: Task,
    ) => {
      if (task.status === "verified") return openPullRequestForVerifiedTask(project, where, task)
      if (task.status === "in_review" && task.pr !== undefined) {
        return reviewPullRequestOfTask(project, where, mergeMode, task, task.pr)
      }
      if (task.status === "discarded" && task.pr !== undefined && task.pr.closedAt === undefined) {
        return closePullRequestOfDiscardedTask(project, where, task, task.pr)
      }
      return Effect.succeed(NO_COUNT)
    }

    const reconcile = (project: ProjectId) =>
      Effect.gen(function* () {
        const record = yield* projectRecordOf(project)
        if (record.forge.pushedAt === undefined) return NOTHING_DONE
        const where = projectForgeOf(record)
        const mergeMode = (yield* settings.get)["review.merge"]
        const report: Record<ReportCount, number> = { ...NOTHING_DONE }
        for (const task of yield* store.tasks(project)) {
          for (const count of yield* stepForTask(project, where, mergeMode, task)) {
            report[count] += 1
          }
        }
        return report satisfies ReconcileReport
      })

    return Reconciler.of({ reconcile })
  }),
)
