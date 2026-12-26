import type {
  AgentName,
  AgentWork,
  ProjectId,
  ProjectSpending,
  SpendingOverview,
  SpendingPeriod,
} from "@agent-os/domain"
import { Context, type DateTime, type Effect } from "effect"
import type { UsageRecorder } from "../agent/index.ts"
import type { StateError } from "../state/index.ts"

/**
 * What the coding agents cost on this device (docs/spending.md). Each use case that opens an
 * agent session gives it the recorder of its run, so all agent work is counted: requirement
 * chats, plans and every task attempt, the failed ones too.
 */
export class Spending extends Context.Service<
  Spending,
  {
    /**
     * The recorder for one new agent session. The run is saved with the first usage that the
     * agent reports, then updated. Each save publishes `SpendingChanged`. A save that fails is
     * logged and never stops the agent's work.
     */
    readonly recorderForNewRun: (input: {
      readonly project: ProjectId
      readonly agent: AgentName
      readonly work: AgentWork
    }) => Effect.Effect<UsageRecorder>
    /** The period ends now. `timeZone` decides when a day starts. */
    readonly overview: (
      period: SpendingPeriod,
      timeZone: DateTime.TimeZone,
    ) => Effect.Effect<SpendingOverview, StateError>
    readonly ofProject: (project: ProjectId) => Effect.Effect<ProjectSpending, StateError>
  }
>()("@agent-os/daemon/spending/Spending") {}
