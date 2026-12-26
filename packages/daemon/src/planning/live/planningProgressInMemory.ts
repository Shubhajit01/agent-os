import type { PlanningProgress, ProjectId, RequirementId, Task } from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { Cause, DateTime, Effect, Exit, Option } from "effect"
import type { DaemonEvents } from "../../state/index.ts"

/** What the end of a plan means for the user. */
const progressAtEndOfPlan = <E extends TaggedFailure>(
  requirement: RequirementId,
  end: Exit.Exit<ReadonlyArray<Task>, E>,
): PlanningProgress => {
  if (Exit.isSuccess(end)) {
    return { _tag: "TasksPlanned", requirement, taskCount: end.value.length }
  }
  const error = Option.getOrUndefined(Exit.findErrorOption(end))
  if (Exit.hasInterrupts(end) || error?._tag === "RequirementNotLocked") {
    return { _tag: "PlanningStopped", requirement }
  }
  return error === undefined
    ? {
        _tag: "PlanningFailed",
        requirement,
        errorCode: "Defect",
        message: String(Cause.squash(end.cause)),
      }
    : {
        _tag: "PlanningFailed",
        requirement,
        errorCode: error._tag,
        message: describeError(error, "named"),
      }
}

/** Keeps the last `PlanningProgress` of each requirement, and sends each change to `DaemonEvents`. */
export const planningProgressInMemory = (daemonEvents: DaemonEvents["Service"]) => {
  const lastProgress = new Map<ProjectId, ReadonlyMap<RequirementId, PlanningProgress>>()

  const report = (project: ProjectId, progress: PlanningProgress) =>
    Effect.suspend(() => {
      const before = lastProgress.get(project) ?? []
      lastProgress.set(project, new Map([...before, [progress.requirement, progress]]))
      return daemonEvents.publish({ _tag: "PlanningProgressChanged", project, progress })
    })

  return {
    progressOfProject: (project: ProjectId) =>
      Effect.sync(() => [...(lastProgress.get(project)?.values() ?? [])]),

    /** Runs `makePlan`, and reports that it runs and how it ended. */
    reportWhileMakingPlan: <E extends TaggedFailure, R>(
      project: ProjectId,
      requirement: RequirementId,
      makePlan: Effect.Effect<ReadonlyArray<Task>, E, R>,
    ) =>
      Effect.gen(function* () {
        const since = yield* DateTime.now
        yield* report(project, { _tag: "AgentPlans", requirement, since })
        return yield* makePlan
      }).pipe(Effect.onExit((end) => report(project, progressAtEndOfPlan(requirement, end)))),
  }
}
