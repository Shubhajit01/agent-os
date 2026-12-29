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

/** Where the chat box of a project's Home is. */
export type ComposerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "CreatingRequirement" }
  | { readonly _tag: "CreateFailed"; readonly reason: string }

export interface NewRequirementComposer {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  /**
   * The model and highest effort of the new requirement. Not set: the agent's setting from
   * Settings. They stay for the next requirement after a send, while the text is cleared.
   */
  readonly chosenModelSettings: Accessor<ModelSettingsOfRequirement>
  readonly chooseModelChoice: (modelChoice: AgentModelChoice) => void
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit) => void
  readonly composerState: Accessor<ComposerState>
  /** Adds the draft text as a new requirement of the project. */
  readonly createRequirement: () => void
}

/**
 * The chat box of a project's Home: "say what you want built". It adds a draft requirement to
 * `project` with the chosen model and effort, then hands it to `whenCreated` with the text, which becomes the
 * first chat message.
 */
export function createNewRequirementComposer(
  project: ProjectId,
  whenCreated: (requirement: RequirementId, firstMessage: string) => void,
): NewRequirementComposer {
  const daemon = useDaemonClientForChanges()
  const [draftText, setDraftText] = createSignal("")
  const [chosenModelSettings, setChosenModelSettings] = createSignal<ModelSettingsOfRequirement>({})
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
          ...chosenModelSettings(),
        }),
      )
      setDraftText("")
      setComposerState({ _tag: "Writing" })
      whenCreated(requirement.id, text)
    } catch (error) {
      setComposerState({ _tag: "CreateFailed", reason: String(error) })
    }
  }

  return {
    draftText,
    changeDraftText: setDraftText,
    chosenModelSettings,
    chooseModelChoice: (modelChoice) =>
      setChosenModelSettings((chosen) => ({ ...chosen, modelChoice })),
    chooseEffortLimit: (effortLimit) =>
      setChosenModelSettings((chosen) => ({ ...chosen, effortLimit })),
    composerState,
    createRequirement: () => void createRequirement(),
  }
}
