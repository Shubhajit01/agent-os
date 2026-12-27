import { Schema } from "effect"

// How much of a subscription is used (docs/spending.md, "Plan limits"). Every value comes from the
// agent: a value that it does not give is absent, never 0.

/**
 * How close the user is to a limit. `NearLimit`: the agent warns about it. `LimitReached`: the agent
 * refuses work until the limit resets.
 */
export const PlanLimitStatus = Schema.Literals(["WithinLimit", "NearLimit", "LimitReached"])
export type PlanLimitStatus = typeof PlanLimitStatus.Type

/** What a limit counts, when the agent gives more than a percentage: money or credits. */
export const PlanLimitAmount = Schema.Struct({
  /** An ISO 4217 code such as `USD`, or a unit such as `credits`. */
  unit: Schema.NonEmptyString,
  used: Schema.optionalKey(Schema.Finite),
  limit: Schema.optionalKey(Schema.Finite),
  remaining: Schema.optionalKey(Schema.Finite),
})
export type PlanLimitAmount = typeof PlanLimitAmount.Type

/** One limit of the user's plan, such as the 5-hour limit or the weekly limit. */
export const PlanLimit = Schema.Struct({
  /** In the agent's words. */
  name: Schema.optionalKey(Schema.NonEmptyString),
  /** From 0; above 100 when the user is over the limit. */
  usedPercent: Schema.optionalKey(Schema.Finite),
  amount: Schema.optionalKey(PlanLimitAmount),
  resetsAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  status: PlanLimitStatus,
})
export type PlanLimit = typeof PlanLimit.Type

/** The limits of one allowance: the plan, one model, or paid extra usage. */
export const PlanLimitGroup = Schema.Struct({
  /** In the agent's words. */
  name: Schema.optionalKey(Schema.NonEmptyString),
  limits: Schema.NonEmptyArray(PlanLimit),
})
export type PlanLimitGroup = typeof PlanLimitGroup.Type

/**
 * The limits of the account that an agent is signed in with, in the agent's order. Work outside
 * Agent OS counts too. Empty: the agent knows no limit, as with an API key.
 */
export const PlanLimits = Schema.Array(PlanLimitGroup)
export type PlanLimits = typeof PlanLimits.Type
