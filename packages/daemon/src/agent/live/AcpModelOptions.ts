import type { AgentModelOffer, AgentOfferedValue } from "@agent-os/domain"
import type { SessionConfigOption } from "@agentclientprotocol/sdk/unstable"

/**
 * The model and effort selects of an ACP session (session config options), found by category,
 * not by id: `model` and `thought_level` (claude-agent-acp: `model`, `effort`; codex-acp: `model`,
 * `reasoning_effort`).
 */
export interface AcpModelOptions {
  readonly offer: AgentModelOffer
  /** The config id of the model select; absent: the agent has none. */
  readonly modelOptionId?: string
  /** The config id of the effort select; absent: the agent has none. */
  readonly effortOptionId?: string
}

type SelectOption = Extract<SessionConfigOption, { readonly type: "select" }>

const selectOfCategory = (
  configOptions: ReadonlyArray<SessionConfigOption>,
  category: string,
): SelectOption | undefined =>
  configOptions.find(
    (option): option is SelectOption => option.type === "select" && option.category === category,
  )

/** The values of a select, with the values of its groups in their order. */
const valuesOfSelect = (select: SelectOption | undefined): ReadonlyArray<AgentOfferedValue> =>
  (select?.options ?? []).flatMap((entry) =>
    "group" in entry
      ? entry.options.map(({ value, name }) => ({ value, name }))
      : [{ value: entry.value, name: entry.name }],
  )

/** The permission mode select of an ACP session, by its category `mode`. */
export const acpModeOptionOf = (
  configOptions: ReadonlyArray<SessionConfigOption> | null | undefined,
) => {
  const select = selectOfCategory(configOptions ?? [], "mode")
  if (select === undefined) return undefined
  return {
    optionId: select.id,
    currentMode: select.currentValue,
    offeredModes: valuesOfSelect(select).map(({ value }) => value),
  }
}

/** The model and effort selects of `session/new` or `session/set_config_option`. */
export const acpModelOptionsOf = (
  configOptions: ReadonlyArray<SessionConfigOption> | null | undefined,
): AcpModelOptions => {
  const modelSelect = selectOfCategory(configOptions ?? [], "model")
  const effortSelect = selectOfCategory(configOptions ?? [], "thought_level")
  return {
    offer: {
      models: valuesOfSelect(modelSelect),
      efforts: valuesOfSelect(effortSelect),
      ...(modelSelect === undefined ? {} : { currentModel: modelSelect.currentValue }),
      ...(effortSelect === undefined ? {} : { currentEffort: effortSelect.currentValue }),
    },
    ...(modelSelect === undefined ? {} : { modelOptionId: modelSelect.id }),
    ...(effortSelect === undefined ? {} : { effortOptionId: effortSelect.id }),
  }
}
