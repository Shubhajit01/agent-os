import type { AgentName, PlanLimits } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo, createSignal, from, onSettled } from "solid-js"
import { agentListQuestion } from "@/lib/agent-list.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import {
  createAnswerOnScreen,
  type DaemonQuestion,
  type KeptAnswers,
  useKeptAnswers,
} from "@/lib/kept-answers.ts"

/** What an agent says about its plan, or why Agent OS could not ask it (such as: not signed in). */
export type AgentPlanLimitsState =
  | { readonly _tag: "Given"; readonly planLimits: PlanLimits }
  | { readonly _tag: "CannotAsk"; readonly reason: string }

/** Starts the agent, which takes a few seconds, so one answer counts as new for a minute. */
export const agentPlanLimitsQuestion = (name: AgentName): DaemonQuestion<AgentPlanLimitsState> => ({
  key: `plan limits of ${name}`,
  ask: (daemon) =>
    Effect.match(daemon["agent.planLimits"]({ name }), {
      onSuccess: (planLimits): AgentPlanLimitsState => ({ _tag: "Given", planLimits }),
      onFailure: (error): AgentPlanLimitsState => ({
        _tag: "CannotAsk",
        reason: daemonErrorMessage(error),
      }),
    }),
  answerIsNewForMillis: 60_000,
  isWorthKeeping: (state) => state._tag === "Given",
})

const REFRESH_MILLIS = 5 * 60_000

/** Counts up while the user can see the page. A hidden tab starts no agent. */
const createRefreshCount = (): Accessor<number> => {
  const [refreshCount, setRefreshCount] = createSignal(0)
  onSettled(() => {
    const refreshing = setInterval(() => {
      if (!document.hidden) setRefreshCount((count) => count + 1)
    }, REFRESH_MILLIS)
    return () => clearInterval(refreshing)
  })
  return refreshCount
}

/** The plan limits of one agent. They load again every 5 minutes. Read them under `Loading`. */
export function createAgentPlanLimits(name: Accessor<AgentName>): Accessor<AgentPlanLimitsState> {
  const refreshCount = createRefreshCount()
  return createAnswerOnScreen(() => {
    refreshCount()
    return agentPlanLimitsQuestion(name())
  })
}

const hasNoPlanLimits = (state: AgentPlanLimitsState) =>
  state._tag === "Given" && state.planLimits.length === 0

const findAgentsWithoutPlanLimits = async (
  keptAnswers: KeptAnswers,
  show: (agents: ReadonlySet<AgentName>) => void,
) => {
  const found = new Set<AgentName>()
  const agents = await keptAnswers.askUnlessNew(agentListQuestion)
  await Promise.all(
    agents.map(async ({ name }) => {
      if (!hasNoPlanLimits(await keptAnswers.askUnlessNew(agentPlanLimitsQuestion(name)))) return
      found.add(name)
      show(new Set(found))
    }),
  )
}

/**
 * The agents that gave no plan limit, so the user may pay them for each use. An agent is absent
 * until it answers, and when it cannot: nothing waits for it.
 */
export function createAgentsWithoutPlanLimits(): Accessor<ReadonlySet<AgentName>> {
  const keptAnswers = useKeptAnswers()
  return createMemo(() =>
    from<ReadonlySet<AgentName>>((show) => {
      show(new Set())
      void findAgentsWithoutPlanLimits(keptAnswers, show).catch(() => undefined)
      return () => undefined
    }),
  )
}
