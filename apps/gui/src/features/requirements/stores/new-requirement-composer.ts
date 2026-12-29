import type {
  AgentEffortLimit,
  AgentModelChoice,
  ModelSettingsOfRequirement,
  ProjectId,
  RequirementId,
  RequirementText,
} from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import { createRememberedModelSettings } from "@/lib/remembered-model-settings.ts"

/** Where the box for a new requirement is. */
export type ComposerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "CreatingRequirement" }
  | { readonly _tag: "CreateFailed"; readonly reason: string }

export interface NewRequirementComposer {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  /**
   * The model and highest effort of the new requirement. Not set: the agent's setting from
   * Settings. This browser keeps them for the next requirement, also after the user leaves the tab.
   */
  readonly chosenModelSettings: Accessor<ModelSettingsOfRequirement>
  readonly chooseModelChoice: (modelChoice: AgentModelChoice) => void
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit) => void
  readonly composerState: Accessor<ComposerState>
  /** Adds the draft text as a new requirement of the project. */
  readonly createRequirement: () => void
}

/**
 * The box for a new requirement: "say what you want built". It adds a draft requirement to
 * `project` with the chosen model and effort, then hands it to `whenCreated`. Its panel sends the
 * text as the first chat message.
 */
export function createNewRequirementComposer(
  project: ProjectId,
  whenCreated: (requirement: RequirementId) => void,
): NewRequirementComposer {
  const daemon = useDaemonClientForChanges()
  const [draftText, setDraftText] = createSignal("")
  const modelSettings = createRememberedModelSettings(`new-requirement.${project}`)
  const [composerState, setComposerState] = createSignal<ComposerState>({ _tag: "Writing" })

  const createRequirement = async () => {
    const text = draftText().trim()
    if (text === "" || composerState()._tag === "CreatingRequirement") return
    setComposerState({ _tag: "CreatingRequirement" })
    try {
      const requirement = await askDaemon(
        daemon["requirement.add"]({
          project,
          text: text as RequirementText,
          ...modelSettings.chosenModelSettings(),
        }),
      )
      setDraftText("")
      setComposerState({ _tag: "Writing" })
      whenCreated(requirement.id)
    } catch (error) {
      setComposerState({ _tag: "CreateFailed", reason: String(error) })
    }
  }

  return {
    draftText,
    changeDraftText: setDraftText,
    ...modelSettings,
    composerState,
    createRequirement: () => void createRequirement(),
  }
}
