import type {
  AgentUpdate,
  Change,
  ProjectId,
  Requirement,
  RequirementId,
  Task,
  TaskId,
} from "./domain.ts"
import { AgentStreamBroke } from "./errors.ts"
import { failure, type Result, success } from "./result.ts"
import type {
  AgentRuntime,
  AgentSession,
  Clock,
  ProjectStateStore,
  RunLog,
  StateAccess,
  Workspaces,
} from "./services.ts"

interface Rows {
  requirements: Map<RequirementId, Requirement>
  tasks: Map<TaskId, Task>
  claimedTasks: Set<TaskId>
}

const copyOf = (rows: Rows): Rows => ({
  requirements: new Map(rows.requirements),
  tasks: new Map(rows.tasks),
  claimedTasks: new Set(rows.claimedTasks),
})

/**
 * An in-memory `ProjectStateStore`. A transaction works on a copy of the rows and keeps it only
 * when the body returns `ok`. One transaction at a time, like SQLite.
 */
export const makeInMemoryStateStore = (start: {
  readonly requirements: ReadonlyArray<Requirement>
  readonly tasks: ReadonlyArray<Task>
}) => {
  let rows: Rows = {
    requirements: new Map(start.requirements.map((row) => [row.id, row])),
    tasks: new Map(start.tasks.map((row) => [row.id, row])),
    claimedTasks: new Set(
      start.tasks.filter((task) => task.status === "claimed").map((task) => task.id),
    ),
  }
  let transactionInProgress: Promise<unknown> = Promise.resolve()
  const appliedChanges: Array<Change> = []

  const applyTo = (
    target: Rows,
    change: Change,
  ): Result<void, { kind: "ChangeError"; reason: string }> => {
    const setRequirementStatus = (id: RequirementId, status: Requirement["status"]) => {
      const row = target.requirements.get(id)
      if (row === undefined) return failure({ kind: "ChangeError" as const, reason: `no ${id}` })
      target.requirements.set(id, { ...row, status })
      return success(undefined)
    }
    const setTaskStatus = (id: TaskId, status: Task["status"]) => {
      const row = target.tasks.get(id)
      if (row === undefined) return failure({ kind: "ChangeError" as const, reason: `no ${id}` })
      target.tasks.set(id, { ...row, status })
      if (status === "discarded") target.claimedTasks.delete(id)
      return success(undefined)
    }
    switch (change.type) {
      case "requirement.locked":
        return setRequirementStatus(change.payload.requirement, "locked")
      case "requirement.replaced":
        return setRequirementStatus(change.payload.requirement, "replaced")
      case "task.discarded":
        return setTaskStatus(change.payload.task, "discarded")
      case "task.started":
        return setTaskStatus(change.payload.task, "running")
    }
  }

  const accessTo = (target: () => Rows): StateAccess => ({
    async apply(_project, change) {
      const applied = applyTo(target(), change)
      if (applied.ok) appliedChanges.push(change)
      return applied
    },
    async requirement(_project, id) {
      const row = target().requirements.get(id)
      return row === undefined
        ? failure({ kind: "RequirementNotFound", requirement: id })
        : success(row)
    },
    async tasksOf(_project, requirement) {
      return [...target().tasks.values()].filter((task) => task.requirementId === requirement)
    },
  })

  const store: ProjectStateStore = {
    ...accessTo(() => rows),
    async transaction(body) {
      const before = transactionInProgress
      let endTransaction = () => {}
      transactionInProgress = new Promise<void>((resolve) => {
        endTransaction = resolve
      })
      await before
      const working = copyOf(rows)
      const changesBefore = appliedChanges.length
      try {
        const answer = await body(accessTo(() => working))
        if (answer.ok) rows = working
        else appliedChanges.length = changesBefore
        return answer
      } catch (thrown) {
        appliedChanges.length = changesBefore
        throw thrown
      } finally {
        endTransaction()
      }
    },
    async heartbeat(_project: ProjectId, task: TaskId) {
      return rows.claimedTasks.has(task) ? success(undefined) : failure({ kind: "ClaimLost", task })
    },
  }
  return {
    store,
    appliedChanges,
    rows: () => rows,
    discardTask: (id: TaskId) => applyTo(rows, { type: "task.discarded", payload: { task: id } }),
  }
}

/** A clock whose `sleep` waits one tick, so that a test runs many heartbeats at once. */
export const instantClock: Clock = {
  sleep: (_milliseconds, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve()
      setTimeout(resolve, 1)
    }),
}

/** What the fake agent does in its turn. */
export type FakeAgentBehaviour =
  | { readonly kind: "Answers"; readonly result: string }
  | { readonly kind: "WorksUntilStopped" }
  | { readonly kind: "Breaks" }

export const makeFakeAgentRuntime = (behaviour: FakeAgentBehaviour) => {
  const sessions = { opened: 0, closed: 0 }
  const runtime: AgentRuntime = {
    async open() {
      sessions.opened += 1
      let closed = false
      const session: AgentSession = {
        async *prompt(_text, signal) {
          yield { kind: "Message", text: "working" } satisfies AgentUpdate
          if (behaviour.kind === "Breaks") throw new AgentStreamBroke("the agent process died")
          if (behaviour.kind === "Answers") {
            yield { kind: "TurnEnded", stopReason: "end_turn", result: behaviour.result }
            return
          }
          while (!signal.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 1))
            yield { kind: "Message", text: "still working" }
          }
          throw new Error("turn cancelled")
        },
        async close() {
          if (!closed) sessions.closed += 1
          closed = true
        },
      }
      return success(session)
    },
  }
  return { runtime, sessions }
}

export const makeFakeWorkspaces = () => {
  const removed: Array<string> = []
  const workspaces: Workspaces = {
    async prepare(_project, task) {
      return success({ path: `/tmp/work/${task.id}`, branch: `agent-os/${task.id}` })
    },
    async remove(_project, workspace) {
      removed.push(workspace.path)
      return success(undefined)
    },
  }
  return { workspaces, removed }
}

export const makeFakeRunLog = () => {
  const finished: Array<TaskId> = []
  const lines: Array<AgentUpdate> = []
  const runLog: RunLog = {
    async write(_project, _task, _attempt, update) {
      lines.push(update)
    },
    async finish(_project, task) {
      finished.push(task)
    },
  }
  return { runLog, finished, lines }
}
