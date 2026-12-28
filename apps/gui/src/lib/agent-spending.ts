import type { ProjectSpending, RequirementId, TaskId } from "@agent-os/domain"
import { Effect } from "effect"
import { createContext, createMemo, useContext } from "solid-js"
import { createSpendingChangeCount } from "./daemon-changes.ts"
import { askDaemon, type DaemonClient } from "./daemon-client.ts"
import { useKeptAnswers } from "./kept-answers.ts"

/** What the agents used on one requirement, and on each kind of its work. */
export type RequirementSpending = ProjectSpending["requirements"][number]

/** What the agents used on one task, and on each of its attempts. */
export type TaskSpending = ProjectSpending["tasks"][number]

/** What the agents used, from the first run until now. Nothing: no agent worked on it yet. */
export interface AgentSpending {
  /** The chat, the plans and every attempt of every task. */
  readonly onRequirement: (id: RequirementId) => RequirementSpending | undefined
  /** Every attempt, the failed ones too. */
  readonly onTask: (id: TaskId) => TaskSpending | undefined
}

/** The amounts beside requirements and tasks, for every screen under the app layout. */
export const AgentSpendingContext = createContext<AgentSpending>()

/** Only under the app layout, which provides it. Read an amount under `Loading`. */
export const useAgentSpending = (): AgentSpending => useContext(AgentSpendingContext)

const loadAgentSpending = (daemon: DaemonClient) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const spendingOfEachProject = yield* Effect.forEach(
      projects,
      ({ id }) => daemon["spending.ofProject"]({ project: id }),
      { concurrency: "unbounded" },
    )
    return {
      onRequirements: new Map(
        spendingOfEachProject.flatMap(({ requirements }) =>
          requirements.map((spending) => [spending.requirement, spending] as const),
        ),
      ),
      onTasks: new Map(
        spendingOfEachProject.flatMap(({ tasks }) =>
          tasks.map((spending) => [spending.task, spending] as const),
        ),
      ),
    }
  })

/**
 * Loads again while agents work, apart from the pages: a page does not load again for an amount. It
 * loads nothing while no amount is on the screen.
 */
export function createAgentSpending(): AgentSpending {
  const daemon = useKeptAnswers().daemonWithSharedReads
  const changeCount = createSpendingChangeCount()
  const spending = createMemo(
    () => {
      changeCount()
      return askDaemon(loadAgentSpending(daemon))
    },
    { lazy: true },
  )
  return {
    onRequirement: (id) => spending().onRequirements.get(id),
    onTask: (id) => spending().onTasks.get(id),
  }
}
