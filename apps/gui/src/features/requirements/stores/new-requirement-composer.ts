import type { ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where the Home chat box is. */
export type ComposerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "CreatingRequirement" }
  | { readonly _tag: "CreateFailed"; readonly reason: string }

export interface NewRequirementComposer {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  /** The project the user picked. `undefined`: the first project. */
  readonly pickedProject: Accessor<ProjectId | undefined>
  readonly pickProject: (project: ProjectId) => void
  readonly composerState: Accessor<ComposerState>
  /** Adds the draft text as a new requirement of `project`. */
  readonly createRequirement: (project: ProjectId) => void
}

/**
 * The Home chat box: "say what you want built". It adds a draft requirement, then hands it to
 * `whenCreated` with the text, which becomes the first chat message.
 */
export function createNewRequirementComposer(
  whenCreated: (project: ProjectId, requirement: RequirementId, firstMessage: string) => void,
  projectPickedAtStart?: ProjectId,
): NewRequirementComposer {
  const daemon = useDaemonClient()
  const [draftText, setDraftText] = createSignal("")
  const [pickedProject, setPickedProject] = createSignal<ProjectId | undefined>(
    projectPickedAtStart,
  )
  const [composerState, setComposerState] = createSignal<ComposerState>({ _tag: "Writing" })

  const createRequirement = async (project: ProjectId) => {
    const text = draftText().trim()
    if (text === "" || composerState()._tag === "CreatingRequirement") return
    setComposerState({ _tag: "CreatingRequirement" })
    try {
      const requirement = await askDaemon(
        daemon["requirement.add"]({ project, text: text as RequirementText }),
      )
      setDraftText("")
      setComposerState({ _tag: "Writing" })
      whenCreated(project, requirement.id, text)
    } catch (error) {
      setComposerState({ _tag: "CreateFailed", reason: String(error) })
    }
  }

  return {
    draftText,
    changeDraftText: setDraftText,
    pickedProject,
    pickProject: setPickedProject,
    composerState,
    createRequirement: (project) => void createRequirement(project),
  }
}
