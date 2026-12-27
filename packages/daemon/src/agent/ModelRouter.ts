import type {
  AgentModelOffer,
  AgentModelSettings,
  AgentName,
  SessionModelRequest,
  WorkForModel,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { StateError } from "../state/index.ts"
import type {
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentStartError,
  ModelChoiceNotOffered,
} from "./Errors.ts"

/**
 * Chooses the model and reasoning effort of each agent session (docs/plans/model-routing.md).
 * Keeps the user's model settings for each agent: rows of `agent-os.sqlite`, device data like
 * the agents. An agent with no row has `DEFAULT_AGENT_MODEL_SETTINGS`. Refinement, planning and
 * task attempts call `requestFor` and pass the result to `AgentRuntime.open`.
 */
export class ModelRouter extends Context.Service<
  ModelRouter,
  {
    /** The agent's settings; never changed: `DEFAULT_AGENT_MODEL_SETTINGS`. */
    readonly settingsOf: (
      agent: AgentName,
    ) => Effect.Effect<AgentModelSettings, AgentNotFound | StateError>
    /**
     * Saves the agent's settings. A `OneModel` model or an `UpTo` effort must be in
     * `offerOf(agent)`, else `ModelChoiceNotOffered` and nothing is saved.
     */
    readonly changeSettings: (
      agent: AgentName,
      settings: AgentModelSettings,
    ) => Effect.Effect<
      AgentModelSettings,
      | AgentNotFound
      | ModelChoiceNotOffered
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | StateError
    >
    /**
     * What the agent offers now, for the selects in Settings. Starts the agent and opens a
     * session in an empty folder of the Agent OS home (no prompt, so it costs nothing; nothing is
     * written in a clone), then stops it. Not saved: the agent's list can change at any time.
     */
    readonly offerOf: (
      agent: AgentName,
    ) => Effect.Effect<
      AgentModelOffer,
      AgentNotFound | AgentStartError | AgentProtocolError | AgentAuthRequired | StateError
    >
    /** The request for one session: the settings, and `chooseModelTier` of the work for `Auto`. */
    readonly requestFor: (
      agent: AgentName,
      work: WorkForModel,
    ) => Effect.Effect<SessionModelRequest, AgentNotFound | StateError>
  }
>()("@agent-os/daemon/agent/ModelRouter") {}
