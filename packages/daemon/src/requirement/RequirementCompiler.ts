import type { CompiledRequirement, Requirement } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"

/** The compile result: a hidden schema, or questions instead of a guess (ADR-5). */
export type CompileResult =
  | { readonly _tag: "Compiled"; readonly compiled: CompiledRequirement }
  | { readonly _tag: "Ambiguous"; readonly questions: ReadonlyArray<string> }

/**
 * Free text to the hidden schema (ADR-3). Pure from the Core's view: it records nothing.
 * Adapter: a prompt to the coding agent; tuned with the decomposition evals.
 */
export class RequirementCompiler extends Context.Service<
  RequirementCompiler,
  {
    readonly compile: (
      requirement: Requirement,
    ) => Effect.Effect<CompileResult, AgentStartError | AgentProtocolError | AgentAuthRequired>
  }
>()("@agent-os/daemon/requirement/RequirementCompiler") {}
