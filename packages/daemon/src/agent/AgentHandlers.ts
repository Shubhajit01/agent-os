import { AGENT_PRESETS, type AgentName } from "@agent-os/domain"
import { AgentRpcs, ApiError, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { AdapterNotInstalled, AgentAdapters } from "./AgentAdapters.ts"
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
 * Handlers for `agent.*` (docs/agents.md). Transport-free: every
 * server Layer shares them.
 */
export const AgentHandlersLive = AgentRpcs.toLayer(
  Effect.gen(function* () {
    // Destructured: `agents.remove(...)` reads like a FileSystem call to the lint rule.
    const { add, list, remove, modelOffer, changeModelSettings, planLimits, savedFacts } =
      yield* Agents
    const adapters = yield* AgentAdapters

    const installPresetAdapterWhenMissing = (name: AgentName, installAllowed: boolean) =>
      Effect.gen(function* () {
        if (!(yield* adapters.needsInstall(name))) return
        if (!installAllowed) {
          const npmPackage = AGENT_PRESETS[name]?.npmPackage ?? name
          return yield* new AdapterNotInstalled({ agent: name, npmPackage })
        }
        yield* adapters.install(name)
      })

    return {
      "agent.add": ({ name, launch, installAdapter }) =>
        (launch === undefined
          ? installPresetAdapterWhenMissing(name, installAdapter === true)
          : Effect.void
        ).pipe(Effect.andThen(add({ name, launch })), Effect.mapError(toAgentApiError)),
      "agent.list": () => list.pipe(Effect.mapError(toAgentApiError)),
      "agent.remove": ({ name }) => remove(name).pipe(Effect.mapError(toAgentApiError)),
      "agent.modelOffer": ({ name }) => modelOffer(name).pipe(Effect.mapError(toAgentApiError)),
      "agent.planLimits": ({ name }) => planLimits(name).pipe(Effect.mapError(toAgentApiError)),
      "agent.savedFacts": ({ name }) => savedFacts(name).pipe(Effect.mapError(toAgentApiError)),
      "agent.changeModelSettings": ({ name, modelSettings }) =>
        changeModelSettings(name, modelSettings).pipe(Effect.mapError(toAgentApiError)),
    }
  }),
)
