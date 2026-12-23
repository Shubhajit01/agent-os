import type { AgentUpdate, ProjectId, RunOutcome, Task } from "./domain.ts"
import {
  type AgentProtocolError,
  type AgentStartError,
  AgentStreamBroke,
  type AttemptStopped,
  type ChangeError,
  type ClaimLost,
  type WorkspaceError,
} from "./errors.ts"
import { failure, type Result, success } from "./result.ts"
import type {
  AgentRuntime,
  AgentSession,
  Clock,
  Logger,
  ProjectStateStore,
  RunLog,
  Workspace,
  Workspaces,
} from "./services.ts"

export type AttemptError =
  WorkspaceError | AgentStartError | AgentProtocolError | ClaimLost | ChangeError | AttemptStopped

const HEARTBEAT_MILLISECONDS = 10_000

/**
 * One attempt of a claimed task, in plain TypeScript. The same work as `runAgentTurn` and `run`
 * in `TaskRunnerLive`: prepare the work tree, start the agent, `task.started`, one turn raced
 * with the heartbeat, each update to the run log. A lost claim (for example a discard) or a
 * `stopSignal` (pause, daemon stop) stops the turn and the agent. The session is closed, the run
 * log finished and the work tree removed, whatever the end. The checks after the turn are left
 * out: they are the same code in both styles.
 */
export const makeTaskAttemptRunner = (dependencies: {
  readonly workspaces: Workspaces
  readonly runtime: AgentRuntime
  readonly runLog: RunLog
  readonly state: ProjectStateStore
  readonly clock: Clock
  readonly logger: Logger
}) => {
  const { workspaces, runtime, runLog, state, clock, logger } = dependencies

  /** Renews the claim until `signal` aborts. Ends with `ClaimLost` when the claim is gone. */
  const keepClaimAlive = async (
    project: ProjectId,
    task: Task,
    signal: AbortSignal,
  ): Promise<Result<"stopped", ClaimLost>> => {
    while (!signal.aborted) {
      const renewed = await state.heartbeat(project, task.id)
      if (!renewed.ok) return renewed
      await clock.sleep(HEARTBEAT_MILLISECONDS, signal)
    }
    return success("stopped")
  }

  /** Reads the turn's updates into the run log until the turn ends or `signal` aborts. */
  const collectUpdates = async (
    project: ProjectId,
    task: Task,
    session: AgentSession,
    signal: AbortSignal,
  ): Promise<Result<ReadonlyArray<AgentUpdate>, AgentProtocolError | AttemptStopped>> => {
    const updates: Array<AgentUpdate> = []
    try {
      for await (const update of session.prompt(`Do the task: ${task.title}`, signal)) {
        await runLog.write(project, task.id, task.attempts, update)
        updates.push(update)
      }
    } catch (thrown) {
      if (signal.aborted) return failure({ kind: "AttemptStopped" })
      if (thrown instanceof AgentStreamBroke) {
        return failure({ kind: "AgentProtocolError", reason: thrown.message })
      }
      throw thrown
    }
    if (signal.aborted) return failure({ kind: "AttemptStopped" })
    return success(updates)
  }

  const readRunOutcome = (
    updates: ReadonlyArray<AgentUpdate>,
  ): Result<RunOutcome, AgentProtocolError> => {
    const turnEnd = updates.filter((update) => update.kind === "TurnEnded").at(-1)
    if (turnEnd?.kind !== "TurnEnded" || turnEnd.stopReason !== "end_turn") {
      return failure({ kind: "AgentProtocolError", reason: "the turn did not end" })
    }
    try {
      return success(JSON.parse(turnEnd.result ?? "") as RunOutcome)
    } catch {
      return failure({ kind: "AgentProtocolError", reason: "the answer is not a run outcome" })
    }
  }

  /**
   * Races the turn with the heartbeat. Whichever ends first aborts the other, and both are
   * waited for, so that no loop runs on after the attempt.
   */
  const raceTurnWithHeartbeat = async (
    project: ProjectId,
    task: Task,
    session: AgentSession,
    stopSignal: AbortSignal,
  ) => {
    const endOfRace = new AbortController()
    const signal = AbortSignal.any([stopSignal, endOfRace.signal])
    const turn = collectUpdates(project, task, session, signal)
    const heartbeat = keepClaimAlive(project, task, signal)
    const lostClaim = heartbeat.then((ended) => (ended.ok ? new Promise<never>(() => {}) : ended))
    try {
      return await Promise.race([turn, lostClaim])
    } finally {
      endOfRace.abort()
      await Promise.allSettled([turn, heartbeat])
    }
  }

  const runAgentTurn = async (
    project: ProjectId,
    task: Task,
    workspace: Workspace,
    stopSignal: AbortSignal,
  ): Promise<Result<RunOutcome, Exclude<AttemptError, WorkspaceError>>> => {
    const opened = await runtime.open({ cwd: workspace.path, access: "workspace-write" })
    if (!opened.ok) return opened
    const session = opened.value
    try {
      const started = await state.apply(project, {
        type: "task.started",
        payload: { task: task.id, attempt: task.attempts },
      })
      if (!started.ok) return started
      const updates = await raceTurnWithHeartbeat(project, task, session, stopSignal)
      if (!updates.ok) return updates
      return readRunOutcome(updates.value)
    } finally {
      await session.close()
    }
  }

  const finishRunLogAndRemoveWorkspace = async (
    project: ProjectId,
    task: Task,
    workspace: Workspace,
  ) => {
    const [, removed] = await Promise.all([
      runLog.finish(project, task.id, task.attempts),
      workspaces.remove(project, workspace),
    ])
    if (!removed.ok) logger.warning("work tree not removed", removed.error)
  }

  return {
    async run(
      project: ProjectId,
      task: Task,
      stopSignal: AbortSignal,
    ): Promise<Result<RunOutcome, AttemptError>> {
      const prepared = await workspaces.prepare(project, task)
      if (!prepared.ok) return prepared
      try {
        return await runAgentTurn(project, task, prepared.value, stopSignal)
      } finally {
        await finishRunLogAndRemoveWorkspace(project, task, prepared.value)
      }
    },
  }
}
