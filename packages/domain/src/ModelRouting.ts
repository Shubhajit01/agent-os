import { Schema } from "effect"
import type { TaskComplexity, TaskSpec } from "./Task.ts"

/**
 * The model router (docs/plans/model-routing.md): Agent OS chooses the agent's model and reasoning
 * effort for each session from how hard the work is, within the limit that the user sets for each
 * agent. Agent OS never hard-codes a model id: it picks from the values that the agent offers.
 */

/** How strong a model a session gets. Each agent preset maps a tier to one of its own models. */
export const ModelTier = Schema.Literals(["light", "everyday", "best"])
export type ModelTier = typeof ModelTier.Type

/**
 * Which model the user wants for an agent.
 * - `AgentsOwnChoice`: Agent OS sets no model; the agent uses the model selected in it (as before).
 * - `Auto`: Agent OS chooses a tier for each session (`chooseModelTier`).
 * - `OneModel`: this model for all work; a value that the agent offers.
 */
export const AgentModelChoice = Schema.TaggedUnion({
  AgentsOwnChoice: {},
  Auto: {},
  OneModel: { model: Schema.NonEmptyString },
})
export type AgentModelChoice = typeof AgentModelChoice.Type

/**
 * The highest reasoning effort that an agent may use (owner, 2026-12-27: the effort is tied
 * directly to the price). It applies to every model choice, also to `AgentsOwnChoice`.
 * `UpTo.effort` is a value that the agent offers, such as `medium`.
 */
export const AgentEffortLimit = Schema.TaggedUnion({
  NoLimit: {},
  UpTo: { effort: Schema.NonEmptyString },
})
export type AgentEffortLimit = typeof AgentEffortLimit.Type

/** The user's model settings for one agent. */
export const AgentModelSettings = Schema.Struct({
  modelChoice: AgentModelChoice,
  effortLimit: AgentEffortLimit,
})
export type AgentModelSettings = typeof AgentModelSettings.Type

/**
 * The settings of a new agent. Effort: up to Medium (owner, 2026-12-27), so even the `best` tier
 * runs at Medium until the user chooses High. Model: `Auto` (cost plan, approved 2026-12-27). It was
 * not tried with a real sign-in: a tier that the agent does not offer leaves the agent's own model.
 */
export const DEFAULT_AGENT_MODEL_SETTINGS: AgentModelSettings = {
  modelChoice: { _tag: "Auto" },
  effortLimit: { _tag: "UpTo", effort: "medium" },
}

/**
 * What the user chose in one requirement, in place of the agent's settings. A field that is not set
 * means the agent's setting.
 */
export type ModelSettingsOfRequirement = {
  readonly modelChoice?: AgentModelChoice
  readonly effortLimit?: AgentEffortLimit
}

/**
 * The agent's settings for the work of one requirement: its chat, its planning and its task
 * attempts (owner, 2026-12-27: the user chooses the effort in the requirement; 2026-12-29: also the
 * model). The requirement's own choice replaces the agent's, also a higher effort than the agent's.
 */
export const modelSettingsForRequirement = (
  agentSettings: AgentModelSettings,
  requirement: ModelSettingsOfRequirement,
): AgentModelSettings => ({
  modelChoice: requirement.modelChoice ?? agentSettings.modelChoice,
  effortLimit: requirement.effortLimit ?? agentSettings.effortLimit,
})

/** What one session asks of the agent's model (`AgentRuntime.open`). */
export const SessionModelRequest = Schema.Struct({
  model: Schema.TaggedUnion({
    AgentsOwnChoice: {},
    Tier: { tier: ModelTier },
    OneModel: { model: Schema.NonEmptyString },
  }),
  effortLimit: AgentEffortLimit,
})
export type SessionModelRequest = typeof SessionModelRequest.Type

/** One value of the agent's model or effort select (an ACP session config option value). */
export const AgentOfferedValue = Schema.Struct({
  value: Schema.NonEmptyString,
  name: Schema.String,
})
export type AgentOfferedValue = typeof AgentOfferedValue.Type

/**
 * The models and efforts that an agent offers in a session. `efforts` is in the agent's order,
 * from low to high, for the model in use. Empty lists: the agent has no such option.
 */
export const AgentModelOffer = Schema.Struct({
  models: Schema.Array(AgentOfferedValue),
  efforts: Schema.Array(AgentOfferedValue),
  currentModel: Schema.optionalKey(Schema.String),
  currentEffort: Schema.optionalKey(Schema.String),
})
export type AgentModelOffer = typeof AgentModelOffer.Type

/** The model and effort that a session runs with, for the run log and the task detail. */
export const ModelInUse = Schema.Struct({
  model: Schema.optionalKey(Schema.String),
  effort: Schema.optionalKey(Schema.String),
  /** Set when the model came from `Auto`. */
  tier: Schema.optionalKey(ModelTier),
})
export type ModelInUse = typeof ModelInUse.Type

/**
 * What a tier means for one agent: a model whose value or name has `modelNameHas` (case is
 * ignored; absent: the agent's own model), and the effort to ask for.
 */
export interface ModelTierTarget {
  readonly modelNameHas?: string
  readonly effort: string
}
export type ModelTierTargets = Readonly<Record<ModelTier, ModelTierTarget>>

/** The work that a session is for, with the facts that `chooseModelTier` uses. */
export type WorkForModel =
  | { readonly _tag: "RequirementChat" }
  | { readonly _tag: "ProjectChat" }
  | { readonly _tag: "Planning" }
  | {
      readonly _tag: "TaskAttempt"
      readonly spec: TaskSpec
      /** Attempts that failed with an error of the agent. A pause or a daemon stop is not one. */
      readonly failedAttempts: number
      /** 0 when the user never retried the task after it failed. */
      readonly attemptsBeforeLastRetry: number
      readonly reworkRounds: number
      /** How many other tasks need a contract that this task provides. */
      readonly tasksThatNeedItsContracts: number
    }

const TIERS_FROM_LOW_TO_HIGH: ReadonlyArray<ModelTier> = ["light", "everyday", "best"]

const TIER_OF_COMPLEXITY: Readonly<Record<TaskComplexity, ModelTier>> = {
  small: "light",
  usual: "everyday",
  hard: "best",
}

const higherTier = (a: ModelTier, b: ModelTier): ModelTier =>
  TIERS_FROM_LOW_TO_HIGH.indexOf(a) >= TIERS_FROM_LOW_TO_HIGH.indexOf(b) ? a : b

const ONE_TIER_UP: Readonly<Record<ModelTier, ModelTier>> = {
  light: "everyday",
  everyday: "best",
  best: "best",
}

/** A task that changes code on `main` or that many tasks build on is never `light`. */
const LEAST_TIER_FOR_SHARED_WORK: ModelTier = "everyday"
const TASKS_THAT_MAKE_A_CONTRACT_SHARED = 3

/**
 * The tier for one session in `Auto`. Planning is always `best`: a bad plan makes every task bad,
 * and planning is a small part of the cost. The requirement chat is `everyday` (cost plan A5): each
 * reply is a new session that can read the repository, and the plan, not the chat, needs the best
 * model. A task starts from the planner's
 * complexity; code can only raise it: shared work is at least `everyday`, and a task whose earlier work
 * was not good enough goes one tier up.
 */
export const chooseModelTier = (work: WorkForModel): ModelTier => {
  if (work._tag === "Planning") return "best"
  if (work._tag === "RequirementChat" || work._tag === "ProjectChat") return "everyday"
  const fromComplexity = TIER_OF_COMPLEXITY[work.spec.complexity ?? "usual"]
  const isSharedWork =
    work.spec.alters.length > 0 ||
    work.tasksThatNeedItsContracts >= TASKS_THAT_MAKE_A_CONTRACT_SHARED
  const forSharedWork = isSharedWork
    ? higherTier(fromComplexity, LEAST_TIER_FOR_SHARED_WORK)
    : fromComplexity
  const earlierWorkWasNotGoodEnough =
    work.failedAttempts > 0 || work.attemptsBeforeLastRetry > 0 || work.reworkRounds > 0
  return earlierWorkWasNotGoodEnough ? ONE_TIER_UP[forSharedWork] : forSharedWork
}

/**
 * The request for one session (`AgentRuntime.open`), from the agent's `modelSettings` and the work.
 * Refinement, planning and the task runner call it after `Agents.get` or `Agents.default`.
 */
export const sessionModelRequestFor = (
  settings: AgentModelSettings,
  work: WorkForModel,
): SessionModelRequest => {
  switch (settings.modelChoice._tag) {
    case "AgentsOwnChoice":
      return { model: { _tag: "AgentsOwnChoice" }, effortLimit: settings.effortLimit }
    case "OneModel":
      return {
        model: { _tag: "OneModel", model: settings.modelChoice.model },
        effortLimit: settings.effortLimit,
      }
    case "Auto":
      return {
        model: { _tag: "Tier", tier: chooseModelTier(work) },
        effortLimit: settings.effortLimit,
      }
  }
}

/** The offered model for a tier target; `undefined` means: keep the agent's own model. */
export const findModelForTier = (
  models: ReadonlyArray<AgentOfferedValue>,
  target: ModelTierTarget,
): AgentOfferedValue | undefined => {
  const nameHas = target.modelNameHas?.toLowerCase()
  if (nameHas === undefined) return undefined
  return models.find(
    (model) =>
      model.value.toLowerCase().includes(nameHas) || model.name.toLowerCase().includes(nameHas),
  )
}

/**
 * Common effort names from low to high. Used only to compare a limit that the model in use does
 * not offer; otherwise the agent's own order counts.
 */
const KNOWN_EFFORTS_FROM_LOW_TO_HIGH = ["minimal", "low", "medium", "high", "xhigh", "max"]

const highestEffortAtOrBelowLimit = (
  efforts: ReadonlyArray<AgentOfferedValue>,
  limit: string,
): AgentOfferedValue | undefined => {
  const indexInOffer = efforts.findIndex((effort) => effort.value === limit)
  if (indexInOffer >= 0) return efforts[indexInOffer]
  const limitRank = KNOWN_EFFORTS_FROM_LOW_TO_HIGH.indexOf(limit)
  const atOrBelow = efforts.filter((effort) => {
    const rank = KNOWN_EFFORTS_FROM_LOW_TO_HIGH.indexOf(effort.value)
    return limitRank >= 0 && rank >= 0 && rank <= limitRank
  })
  return atOrBelow.at(-1) ?? efforts[0]
}

/**
 * The effort to set for a session, or `undefined` to leave the agent's effort as it is. Starts
 * from `wanted` when the model offers it, else from the agent's current effort; then never above
 * the limit. A limit that the model does not offer counts as the highest offered effort below it
 * by common names; an unknown limit counts as the lowest offered effort, because the limit is
 * about price.
 */
export const chooseEffortWithinLimit = (input: {
  readonly efforts: ReadonlyArray<AgentOfferedValue>
  readonly currentEffort: string | undefined
  readonly wanted: string | undefined
  readonly limit: AgentEffortLimit
}): string | undefined => {
  const { efforts, currentEffort, wanted, limit } = input
  const wantedIsOffered = efforts.some((effort) => effort.value === wanted)
  const startingEffort = wantedIsOffered ? wanted : currentEffort
  if (limit._tag === "NoLimit")
    return wantedIsOffered && wanted !== currentEffort ? wanted : undefined
  const ceiling = highestEffortAtOrBelowLimit(efforts, limit.effort)
  if (ceiling === undefined) return undefined
  const startingIndex = efforts.findIndex((effort) => effort.value === startingEffort)
  const ceilingIndex = efforts.indexOf(ceiling)
  const startingIsWithinLimit = startingIndex >= 0 && startingIndex <= ceilingIndex
  if (!startingIsWithinLimit) return ceiling.value
  return startingEffort === currentEffort ? undefined : startingEffort
}
