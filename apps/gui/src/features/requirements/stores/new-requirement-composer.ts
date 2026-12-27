import type { ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where the chat box of a project's Home is. */
export type ComposerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "CreatingRequirement" }
  | { readonly _tag: "CreateFailed"; readonly reason: string }

export interface NewRequirementComposer {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  readonly composerState: Accessor<ComposerState>
  /** Adds the draft text as a new requirement of the project. */
  readonly createRequirement: () => void
}

/**
 * The chat box of a project's Home: "say what you want built". It adds a draft requirement to
 * `project`, then hands it to `whenCreated` with the text, which becomes the first chat message.
 */
export function createNewRequirementComposer(
  project: ProjectId,
  whenCreated: (requirement: RequirementId, firstMessage: string) => void,
): NewRequirementComposer {
  const daemon = useDaemonClient()
  const [draftText, setDraftText] = createSignal("")
  const [composerState, setComposerState] = createSignal<ComposerState>({ _tag: "Writing" })

  const createRequirement = async () => {
    const text = draftText().trim()
    if (text === "" || composerState()._tag === "CreatingRequirement") return
    setComposerState({ _tag: "CreatingRequirement" })
    try {
      const requirement = await askDaemon(
        daemon["requirement.add"]({ project, text: text as RequirementText }),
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
    composerState,
    createRequirement: () => void createRequirement(),
  }
}
