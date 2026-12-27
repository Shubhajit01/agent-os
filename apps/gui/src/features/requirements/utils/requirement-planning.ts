import { type PlanningProgress, type Requirement, requirementNumberText } from "@agent-os/domain"

/** Where the plan of a locked requirement is, as the screens show it. */
export type RequirementPlanning =
  | { readonly _tag: "NotPlanned" }
  | Extract<PlanningProgress, { readonly _tag: "AgentPlans" }>
  | Extract<PlanningProgress, { readonly _tag: "PlanningFailed" }>
  /** A project has one plan at a time: this requirement waits until the other plan ends. */
  | {
      readonly _tag: "AnotherRequirementIsPlanned"
      /** `REQ-3`, or "another requirement" when it is not known. */
      readonly otherRequirement: string
    }

/** The plan of `requirement`, from the last plans of its project (`requirement.planningProgress`). */
export const planningOfRequirement = (
  requirement: Requirement,
  projectPlans: ReadonlyArray<PlanningProgress>,
  projectRequirements: ReadonlyArray<Requirement>,
): RequirementPlanning => {
  const runningPlan = projectPlans.find((plan) => plan._tag === "AgentPlans")
  if (runningPlan?.requirement === requirement.id) return runningPlan
  if (runningPlan !== undefined) {
    const other = projectRequirements.find(({ id }) => id === runningPlan.requirement)
    return {
      _tag: "AnotherRequirementIsPlanned",
      otherRequirement: other === undefined ? "another requirement" : requirementNumberText(other),
    }
  }
  const ownPlan = projectPlans.find((plan) => plan.requirement === requirement.id)
  return ownPlan?._tag === "PlanningFailed" ? ownPlan : { _tag: "NotPlanned" }
}

const WHAT_HAPPENED_BY_ERROR_CODE: Readonly<Record<string, string>> = {
  AgentNotFound: "No agent is added.",
  AgentAuthRequired: "The agent is not signed in.",
  AgentUsageLimitReached: "The agent reached its usage limit.",
  AgentStartError: "The agent did not start.",
  AgentProtocolError: "The agent stopped before the plan was ready.",
  InvalidPlan: "The agent made a plan that cannot work.",
}

/** Why a plan failed: one sentence in the user's words, and the error's own text when it adds something. */
export const planningFailureInWords = (failure: {
  readonly errorCode: string
  readonly message: string
}): { readonly whatHappened: string; readonly details: string | undefined } => ({
  whatHappened: WHAT_HAPPENED_BY_ERROR_CODE[failure.errorCode] ?? "An error stopped the plan.",
  details:
    failure.message === "" || ["AgentNotFound", "AgentAuthRequired"].includes(failure.errorCode)
      ? undefined
      : failure.message,
})
