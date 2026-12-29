import type { Effect } from "effect"

/** What a tool tells the agent. */
export type AgentToolAnswer =
  | { readonly _tag: "ToolGaveResult"; readonly text: string }
  /** Bad input, or something the tool does not do. The agent can call it again. */
  | { readonly _tag: "ToolRefused"; readonly reason: string }

/**
 * One tool of Agent OS that an agent can call during a session (`AgentRuntime.open`). It runs in the
 * daemon. `input` comes from the agent, so `run` decodes it before use.
 */
export interface AgentTool {
  /** Lower case with `_`, such as `start_requirement`. */
  readonly name: string
  readonly description: string
  /** JSON Schema (object) of `input`. */
  readonly inputSchema: Readonly<Record<string, unknown>>
  readonly run: (input: unknown) => Effect.Effect<AgentToolAnswer>
}
