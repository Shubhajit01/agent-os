import { Schema } from "effect"
import { RequirementId } from "./Ids.ts"

/** Free text from the user (ADR-3: free text in). */
export const RequirementText = Schema.NonEmptyString.pipe(Schema.brand("RequirementText"))
export type RequirementText = typeof RequirementText.Type

/** Versions start at 1. Each `requirement.revised` adds one. */
export const RequirementVersion = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).pipe(
  Schema.brand("RequirementVersion"),
)
export type RequirementVersion = typeof RequirementVersion.Type

/**
 * The hidden schema of one requirement version (ADR-3: structured inside).
 * The user never sees it. DRAFT: the fields will change after the decomposition evals.
 */
export const CompiledRequirement = Schema.Struct({
  requirementId: RequirementId,
  version: RequirementVersion,
  goal: Schema.String,
  acceptanceCriteria: Schema.Array(Schema.String),
  constraints: Schema.Array(Schema.String),
  outOfScope: Schema.Array(Schema.String),
})
export type CompiledRequirement = typeof CompiledRequirement.Type

export const RequirementStatus = Schema.Literals([
  "draft", // created or revised, not compiled yet
  "blocked", // compile found an ambiguity; a discussion is open (ADR-5)
  "compiled", // has a hidden schema for its current version
  "planned", // has a task subtree for its current version
  "done", // every task of the current subtree is done
  "failed", // every task of the current subtree ended, and at least one failed (slice 5)
])
export type RequirementStatus = typeof RequirementStatus.Type

/** One row of the `requirements` table. */
export const Requirement = Schema.Struct({
  id: RequirementId,
  version: RequirementVersion,
  text: RequirementText,
  status: RequirementStatus,
  compiled: Schema.optionalKey(CompiledRequirement),
})
export type Requirement = typeof Requirement.Type
