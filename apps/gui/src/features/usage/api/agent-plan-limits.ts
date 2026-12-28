import type { AgentName, PlanLimits } from "@agent-os/domain"
import { type DateTime, Effect } from "effect"
import { type Accessor, createMemo, createSignal, onSettled } from "solid-js"
import { agentListQuestion } from "@/lib/agent-list.ts"
import { daemonErrorCodeIs } from "@/lib/daemon-error-code.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { type DaemonQuestion, useKeptAnswers } from "@/lib/kept-answers.ts"

/** What an agent says about its plan, or why Agent OS could not ask it. */
export type AgentPlanLimitsState =
  /** `savedAt`: an earlier answer, which shows until the agent gives a new one. */
  | { readonly _tag: "Given"; readonly planLimits: PlanLimits; readonly savedAt?: DateTime.Utc }
  | { readonly _tag: "NotSignedIn" }
  | { readonly _tag: "CannotAsk"; readonly reason: string }

/** Starts the agent, which takes a few seconds, so one answer counts as new for a minute. */
export const agentPlanLimitsQuestion = (name: AgentName): DaemonQuestion<AgentPlanLimitsState> => ({
  key: `plan limits of ${name}`,
  ask: (daemon) =>
    Effect.match(daemon["agent.planLimits"]({ name }), {
      onSuccess: (planLimits): AgentPlanLimitsState => ({ _tag: "Given", planLimits }),
      onFailure: (error): AgentPlanLimitsState =>
        daemonErrorCodeIs(error, "AgentAuthRequired")
          ? { _tag: "NotSignedIn" }
          : { _tag: "CannotAsk", reason: daemonErrorMessage(error) },
    }),
  askSaved: (daemon) =>
    Effect.map(daemon["agent.savedFacts"]({ name }), ({ planLimits }) =>
      planLimits === undefined
        ? undefined
        : ({ _tag: "Given", planLimits: planLimits.limits, savedAt: planLimits.savedAt } as const),
    ),
  answerIsNewForMillis: 60_000,
  isWorthKeeping: (state) => state._tag === "Given",
})

const REFRESH_MILLIS = 5 * 60_000

/** Runs `refresh` now, every 5 minutes, and when the user comes back to the tab. A hidden tab starts no agent. */
const refreshWhileVisible = (refresh: () => void) =>
  onSettled(() => {
    const refreshIfVisible = () => {
      if (!document.hidden) refresh()
    }
    refresh()
    const refreshing = setInterval(refreshIfVisible, REFRESH_MILLIS)
    document.addEventListener("visibilitychange", refreshIfVisible)
    return () => {
      clearInterval(refreshing)
      document.removeEventListener("visibilitychange", refreshIfVisible)
    }
  })

export type AgentListState =
  | { readonly _tag: "WaitingForAgentList" }
  | { readonly _tag: "Listed" }
  | { readonly _tag: "AgentListDidNotLoad"; readonly reason: string }

export interface PlanLimitsOfAgents {
  readonly agentList: Accessor<AgentListState>
  /** Empty until the daemon gives the list. */
  readonly agents: Accessor<ReadonlyArray<AgentName>>
  /** The newest answer of an agent. Nothing until its first one. */
  readonly stateOf: (name: AgentName) => AgentPlanLimitsState | undefined
  /** The agents that said that they have no plan limits, so the user may pay them for each use. */
  readonly agentsWithoutPlanLimits: Accessor<ReadonlySet<AgentName>>
}

/** The plan limits of every agent, each as soon as it answers. The whole Usage page reads this one source. */
export function createPlanLimitsOfAgents(): PlanLimitsOfAgents {
  const keptAnswers = useKeptAnswers()
  const [agents, setAgents] = createSignal<ReadonlyArray<AgentName>>([])
  const [states, setStates] = createSignal<ReadonlyMap<AgentName, AgentPlanLimitsState>>(new Map())
  const [agentList, setAgentList] = createSignal<AgentListState>({ _tag: "WaitingForAgentList" })
  const showState = (name: AgentName, state: AgentPlanLimitsState) =>
    setStates((shown) => new Map(shown).set(name, state))

  const askAgent = async (name: AgentName) => {
    const question = agentPlanLimitsQuestion(name)
    if (!states().has(name)) await keptAnswers.keepSavedAnswer(question)
    const kept = keptAnswers.keptAnswerTo(question)
    if (kept !== undefined) showState(name, kept.answer)
    showState(name, (await keptAnswers.askUnlessNew(question)).answer)
  }
  const askEachAgent = async () => {
    const agentList = await keptAnswers.askUnlessNew(agentListQuestion)
    const names = agentList.answer.map(({ name }) => name)
    setAgents(names)
    setAgentList({ _tag: "Listed" })
    await Promise.all(names.map(askAgent))
  }
  const showWhyTheListDidNotLoad = (error: unknown) =>
    setAgentList((shown) =>
      shown._tag === "Listed"
        ? shown
        : { _tag: "AgentListDidNotLoad", reason: daemonErrorMessage(error) },
    )
  // A memo, so that the chart is drawn again only when the set of agents changes.
  const agentsWithoutPlanLimits = createMemo(
    () =>
      new Set(
        agents().filter((name) => {
          const state = states().get(name)
          return state?._tag === "Given" && state.planLimits.length === 0
        }),
      ),
    {
      equals: (before, after) =>
        before.size === after.size && [...before].every((name) => after.has(name)),
    },
  )
  refreshWhileVisible(() => void askEachAgent().catch(showWhyTheListDidNotLoad))

  return {
    agentList,
    agents,
    stateOf: (name) => states().get(name),
    agentsWithoutPlanLimits,
  }
}
