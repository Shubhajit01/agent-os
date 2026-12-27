import type { AgentEffortLimit, ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import { effortLimitField } from "../utils/requirement-effort-choices.ts"

/** Where the chat box of a project's Home is. */
export type ComposerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "CreatingRequirement" }
  | { readonly _tag: "CreateFailed"; readonly reason: string }

export interface NewRequirementComposer {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  /**
   * The highest effort of the new requirement. `undefined`: the agent's limit from Settings. It
   * stays for the next requirement after a send, while the text is cleared.
   */
  readonly effortLimit: Accessor<AgentEffortLimit | undefined>
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit | undefined) => void
  readonly composerState: Accessor<ComposerState>
  /** Adds the draft text as a new requirement of the project. */
  readonly createRequirement: () => void
}

/**
 * The chat box of a project's Home: "say what you want built". It adds a draft requirement to
 * `project` with the chosen effort, then hands it to `whenCreated` with the text, which becomes the
 * first chat message.
 */
export function createNewRequirementComposer(
  project: ProjectId,
  whenCreated: (requirement: RequirementId, firstMessage: string) => void,
): NewRequirementComposer {
  const daemon = useDaemonClientForChanges()
  const [draftText, setDraftText] = createSignal("")
  const [effortLimit, setEffortLimit] = createSignal<AgentEffortLimit | undefined>(undefined)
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
          ...effortLimitField(effortLimit()),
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
    effortLimit,
    chooseEffortLimit: setEffortLimit,
    composerState,
    createRequirement: () => void createRequirement(),
  }
}
