import {
  AgentEffortLimit,
  AgentModelChoice,
  type ModelSettingsOfRequirement,
} from "@agent-os/domain"
import { Option, Schema } from "effect"
import { type Accessor, createSignal } from "solid-js"

const SavedModelSettings = Schema.fromJsonString(
  Schema.Struct({
    modelChoice: Schema.optionalKey(AgentModelChoice),
    effortLimit: Schema.optionalKey(AgentEffortLimit),
  }),
)

export interface RememberedModelSettings {
  readonly chosenModelSettings: Accessor<ModelSettingsOfRequirement>
  readonly chooseModelChoice: (modelChoice: AgentModelChoice) => void
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit) => void
}

/**
 * The model and highest effort that the user chose in one message box, named by `box`. They are
 * kept in this browser, so they are still there when the user comes back to the box.
 */
export function createRememberedModelSettings(box: string): RememberedModelSettings {
  const key = `agent-os.model-settings.${box}`
  let latest: ModelSettingsOfRequirement = Option.getOrElse(
    Schema.decodeUnknownOption(SavedModelSettings)(window.localStorage.getItem(key) ?? "{}"),
    () => ({}),
  )
  const [chosenModelSettings, setChosenModelSettings] = createSignal(latest)
  const remember = (chosen: ModelSettingsOfRequirement) => {
    latest = chosen
    setChosenModelSettings(chosen)
    window.localStorage.setItem(key, JSON.stringify(chosen))
  }
  return {
    chosenModelSettings,
    chooseModelChoice: (modelChoice) => remember({ ...latest, modelChoice }),
    chooseEffortLimit: (effortLimit) => remember({ ...latest, effortLimit }),
  }
}
