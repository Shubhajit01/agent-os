import { AgentRpcs, ApiError, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Agents } from "./Agents.ts"
import { AgentStartError } from "./Errors.ts"

/**
 * Every agent error is `ApiError` with `code` = the tag. A start error of a preset adds the
 * install command to the message, so the CLI and the GUI can show it as it is.
 */
export const toAgentApiError = (e: TaggedFailure) => {
  const api = toApiError(e, "named")
  return e instanceof AgentStartError && e.install !== undefined
    ? new ApiError({ code: api.code, message: `${api.message}\nInstall it: ${e.install}` })
    : api
}

/**
 * Handlers for `agent.*` (flows 4a and 4b in docs/slice4-agents.md). Transport-free: every
 * server Layer shares them.
 */
export const AgentHandlersLive = AgentRpcs.toLayer(
  Effect.gen(function* () {
    // Destructured: `agents.remove(...)` reads like a FileSystem call to the lint rule.
    const { add, list, remove } = yield* Agents
    return {
      "agent.add": ({ name, launch }) =>
        add({ name, launch }).pipe(Effect.mapError(toAgentApiError)),
      "agent.list": () => list.pipe(Effect.mapError(toAgentApiError)),
      "agent.remove": ({ name }) => remove(name).pipe(Effect.mapError(toAgentApiError)),
    }
  }),
)
