import {
  deriveDependenciesAndConflicts,
  FinalTaskStatus,
  type GraphEdge,
  modelSettingsForRequirement,
  onlyTaskOfSmallWork,
  PlanInProgress,
  PlanNotWaitingForApproval,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementNotLocked,
  sessionModelRequestFor,
  type TaskId,
  type UnfinishedTask,
  UnsuccessfulTaskStatus,
} from "@agent-os/domain"
import { Duration, Effect, Layer, Option, Result, Stream } from "effect"
import { AgentProtocolError, Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Permissions } from "../../permission/index.ts"
import { Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"
import { Planner, type ReplacementContext, type UnfinishedWork } from "../Planner.ts"
import { Planning } from "../Planning.ts"
import { planningProgressInMemory } from "./planningProgressInMemory.ts"

/**
 * `Planning` on the Core state (docs/planning.md): the default agent plans a locked
 * requirement through `Planner`, or its form gives the only task when the work is small
 * (`onlyTaskOfSmallWork`); the plan is stored in one transaction. Changes are made by
 * this daemon for the local user. A replacement (slice 8) gets `ChangeManager.replacementContext`,
 * and the tasks that waited for its discarded work wait for the new providers. At Careful the plan
 * waits for the user's approval. Needs `Projects`, `Agents`, `Planner`, `ChangeManager`,
 * `Permissions`, `Spending`, `IdGenerator`, `ProjectStateStore`, `DaemonEvents` and `DeviceIdentity`.
 */
const FINAL: ReadonlySet<string> = new Set(FinalTaskStatus.literals)
const UNSUCCESSFUL: ReadonlySet<string> = new Set(UnsuccessfulTaskStatus.literals)

/**
 * An agent that hangs must not hold the project's one plan forever. A plan of a big repository takes
 * some minutes.
 */
export const LONGEST_PLANNING_TURN = Duration.minutes(30)

export const PlanningLive = Layer.effect(
  Planning,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    const planner = yield* Planner
    const changes = yield* ChangeManager
    const ids = yield* IdGenerator
    const permissions = yield* Permissions
    const spending = yield* Spending
    const state = yield* ProjectStateStore
    const daemonEvents = yield* DaemonEvents
    const progress = planningProgressInMemory(daemonEvents)
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    /**
     * Projects with a plan running in this daemon: one plan per project at a time, because a
     * plan reads the project's open work. One daemon per device (Lifecycle), so an in-memory
     * lock is enough; the checks again in the transaction are the safety net.
     */
    const running = new Set<ProjectId>()
    const onePlanAtATimeForProject = <A, E, R>(
      project: ProjectId,
      body: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E | PlanInProgress, R> =>
      Effect.acquireUseRelease(
        Effect.suspend(() => {
          if (running.has(project)) return Effect.fail(new PlanInProgress({ project }))
          running.add(project)
          return Effect.void
        }),
        () => body,
        () => Effect.sync(() => running.delete(project)),
      )

    /** The requirement, if it is `locked`. */
    const locked = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* state.requirement(project, id)
        if (requirement.status !== "locked") {
          return yield* new RequirementNotLocked({ requirement: id, status: requirement.status })
        }
        return requirement
      })

    /** Never succeeds: fails with `RequirementNotLocked` when the user cancels or replaces it. */
    const failWhenNoLongerLocked = (project: ProjectId, id: RequirementId) =>
      daemonEvents.subscribe.pipe(
        Stream.filter(
          (event) => event._tag === "ProjectChangeApplied" && event.project === project,
        ),
        Stream.runForEach(() => locked(project, id)),
        Effect.andThen(Effect.never),
      )

    const stopTurnAtTimeLimit = Effect.timeoutOrElse({
      duration: LONGEST_PLANNING_TURN,
      orElse: () =>
        Effect.fail(
          new AgentProtocolError({
            reason: `the agent did not finish the plan in ${Duration.toMinutes(LONGEST_PLANNING_TURN)} minutes`,
          }),
        ),
    })

    /** Unfinished tasks of the other requirements of the project, as graph nodes. */
    const openTasks = (project: ProjectId, id: RequirementId) =>
      Effect.map(state.tasks(project), (tasks) =>
        tasks
          .filter((t) => t.requirementId !== id && !FINAL.has(t.status))
          .map((t): UnfinishedTask => ({ key: t.id, spec: t.spec, dependsOn: t.dependsOn })),
      )

    const replacementContextOf = (project: ProjectId, requirement: Requirement) =>
      Effect.map(changes.replacementContext(project, requirement), Option.getOrUndefined)

    /**
     * The waiting task `edge.from` no longer waits for the failed or discarded tasks that
     * provided `edge.contract`. Done before any new edge, so an old path through a task that
     * will never finish cannot make a cycle.
     */
    const stopWaitingForUnsuccessfulProviders = (project: ProjectId, edge: GraphEdge) =>
      Effect.gen(function* () {
        const tasks = yield* state.tasks(project)
        const waiting = tasks.find((t) => t.id === edge.from)
        const unsuccessfulProviders = tasks.filter(
          (t) =>
            UNSUCCESSFUL.has(t.status) &&
            waiting?.dependsOn.includes(t.id) === true &&
            t.spec.provides.includes(edge.contract),
        )
        for (const provider of unsuccessfulProviders) {
          yield* state.applyChange(
            project,
            { type: "task.edge.removed", payload: { from: edge.from as TaskId, to: provider.id } },
            actor,
          )
        }
      })

    const askForApprovalAtCareful = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        if ((yield* permissions.autonomyOf(project)) !== "Careful") return
        yield* state.applyChange(
          project,
          { type: "requirement.plan.approval.asked", payload: { requirement: id } },
          actor,
        )
      })

    const withReplacement = (replacement: ReplacementContext | undefined) =>
      replacement === undefined ? {} : { replacement }

    const contractsToProvideAgainOf = (replacement: ReplacementContext | undefined) =>
      replacement === undefined
        ? {}
        : { contractsToProvideAgain: replacement.contractsToProvideAgain }

    const askPlanningAgent = (
      project: ProjectId,
      repo: string,
      requirement: Requirement,
      openWork: UnfinishedWork,
    ) =>
      Effect.gen(function* () {
        const id = requirement.id
        const agent = yield* agents.default
        yield* Effect.logInfo(`Agent ${agent.name} plans requirement ${id}`)
        const askAgent = planner.askAgentForTasks({
          launch: agent.launch,
          recordUsage: yield* spending.recorderForNewRun({
            project,
            agent: agent.name,
            work: { _tag: "Planning", requirement: id },
          }),
          model: sessionModelRequestFor(
            modelSettingsForRequirement(agent.modelSettings, requirement.effortLimit),
            { _tag: "Planning" },
          ),
          repo,
          requirement,
          openWork,
          ...withReplacement(yield* replacementContextOf(project, requirement)),
        })
        return yield* Effect.raceFirst(
          failWhenNoLongerLocked(project, id),
          stopTurnAtTimeLimit(askAgent),
        )
      })

    /** From the form when the work is small, else from the planning agent. */
    const draftTasks = (project: ProjectId, repo: string, requirement: Requirement) =>
      Effect.gen(function* () {
        const id = requirement.id
        const openWork: UnfinishedWork = {
          tasks: yield* openTasks(project, id),
          requirements: (yield* state.requirements(project)).filter(
            (r) => r.status === "locked" && r.id !== id,
          ),
        }
        const onlyTask = onlyTaskOfSmallWork(requirement, openWork.tasks)
        if (onlyTask === undefined) {
          return (yield* askPlanningAgent(project, repo, requirement, openWork)).tasks
        }
        yield* Effect.logInfo(`Requirement ${id} is small: one task, no planning agent`)
        return [onlyTask]
      })

    /** The drafted tasks, then their edges, stored in one transaction. */
    const makePlan = (project: ProjectId, repo: string, requirement: Requirement) =>
      Effect.gen(function* () {
        const id = requirement.id
        const drafts = yield* draftTasks(project, repo, requirement)
        const nodes = drafts.map(({ key, ...spec }) => ({ key, spec }))
        const taskIds = new Map<string, TaskId>()
        for (const node of nodes) {
          taskIds.set(node.key, (yield* ids.make("task")) as TaskId)
        }
        /** A key of the plan to its new task ID; an open task's key is its ID already. */
        const idOf = (key: string) => taskIds.get(key) ?? (key as TaskId)
        const storePlannedTasks = Effect.forEach(
          nodes,
          (node) =>
            state.applyChange(
              project,
              {
                type: "task.planned",
                payload: {
                  task: idOf(node.key),
                  requirement: id,
                  version: requirement.version,
                  spec: node.spec,
                },
              },
              actor,
            ),
          { discard: true },
        )
        const addEdges = (edges: ReadonlyArray<GraphEdge>) =>
          Effect.forEach(
            edges,
            (edge) =>
              state.applyChange(
                project,
                {
                  type: "task.edge.added",
                  payload: { from: idOf(edge.from), to: idOf(edge.to) },
                },
                actor,
              ),
            { discard: true },
          )
        yield* state.transaction(
          Effect.gen(function* () {
            // Again inside the transaction, with the open work as it is now (V1).
            yield* locked(project, id)
            const graph = deriveDependenciesAndConflicts({
              plan: nodes,
              open: yield* openTasks(project, id),
              ...contractsToProvideAgainOf(yield* replacementContextOf(project, requirement)),
            })
            if (Result.isFailure(graph)) return yield* graph.failure
            yield* storePlannedTasks
            for (const edge of graph.success.edgesFromWaitingTasks) {
              yield* stopWaitingForUnsuccessfulProviders(project, edge)
            }
            yield* addEdges([...graph.success.edges, ...graph.success.edgesFromWaitingTasks])
            yield* askForApprovalAtCareful(project, id)
          }),
        )
        const planned = new Set(taskIds.values())
        const byId = new Map(
          (yield* state.tasks(project)).filter((t) => planned.has(t.id)).map((t) => [t.id, t]),
        )
        return nodes.flatMap((n) => byId.get(idOf(n.key)) ?? [])
      })

    return Planning.of({
      planRequirement: (project, id) =>
        onePlanAtATimeForProject(
          project,
          Effect.gen(function* () {
            const { path } = yield* projects.get(project)
            const requirement = yield* locked(project, id)
            return yield* progress.reportWhileMakingPlan(
              project,
              id,
              makePlan(project, path, requirement),
            )
          }),
        ),

      planningProgress: progress.progressOfProject,

      approvePlan: (project, id) =>
        Effect.gen(function* () {
          yield* projects.get(project)
          yield* state.transaction(
            Effect.gen(function* () {
              const requirement = yield* state.requirement(project, id)
              if (requirement.status !== "waiting_for_approval") {
                return yield* new PlanNotWaitingForApproval({
                  requirement: id,
                  status: requirement.status,
                })
              }
              yield* state.applyChange(
                project,
                { type: "requirement.plan.approved", payload: { requirement: id } },
                actor,
              )
            }),
          )
          return yield* state.requirement(project, id)
        }),
      tasks: (project) => state.tasks(project),
    })
  }),
)
