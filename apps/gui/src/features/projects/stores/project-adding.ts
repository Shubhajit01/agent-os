import type { FolderEntry, ProjectAppearance } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { DEFAULT_PROJECT_APPEARANCE } from "@/components/icons/project-icon.tsx"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/**
 * Where "Add a project" is: step 1 picks the folder (a git repository, or a plain folder that
 * Agent OS makes one), step 2 its name and look.
 */
export type AddProjectStep =
  | { readonly _tag: "ChoosingFolder" }
  | { readonly _tag: "ChoosingLook"; readonly folder: typeof FolderEntry.Type }

/** What the "Add project" button did last. */
export type ProjectAddingState =
  | { readonly _tag: "WaitingForTheUser" }
  | { readonly _tag: "Adding" }
  | { readonly _tag: "NameTaken"; readonly takenRepo: string }
  | { readonly _tag: "AddFailed"; readonly reason: string }

export interface ProjectAdding {
  readonly step: Accessor<AddProjectStep>
  /** The folder that step 1 shows; it starts at the home folder. */
  readonly browsedFolder: Accessor<string>
  /** Shows the folders in `path`; the chosen folder is forgotten. */
  readonly openFolder: (path: string) => void
  /** The folder of step 1 that the user chose, until "Use this folder". */
  readonly chosenFolder: Accessor<typeof FolderEntry.Type | undefined>
  readonly chooseFolder: (folder: typeof FolderEntry.Type) => void
  /** Goes to step 2 with the chosen folder's name as the project name. */
  readonly useChosenFolder: () => void
  readonly goBackToFolders: () => void
  readonly name: Accessor<string>
  readonly setName: (name: string) => void
  readonly appearance: Accessor<ProjectAppearance>
  readonly setAppearance: (appearance: ProjectAppearance) => void
  readonly addingState: Accessor<ProjectAddingState>
  /**
   * `project.init` with the name and the look, in one call. A plain folder becomes a git
   * repository first, and a repository with no commit gets one
   * (`makeRepositoryAndFirstCommitIfMissing`). A name taken on the forge puts the
   * daemon's free name in the name field, for the user to check and add again.
   */
  readonly addProject: () => void
}

const HOME_FOLDER = "~"

/** "Add a project": its two steps, and the call that adds it. `onAdded` runs once it is added. */
export function createProjectAdding(onAdded: () => void): ProjectAdding {
  const daemon = useDaemonClient()
  const [step, setStep] = createSignal<AddProjectStep>({ _tag: "ChoosingFolder" })
  const [browsedFolder, setBrowsedFolder] = createSignal(HOME_FOLDER)
  const [chosenFolder, setChosenFolder] = createSignal<typeof FolderEntry.Type>()
  const [name, setName] = createSignal("")
  const [appearance, setAppearance] = createSignal<ProjectAppearance>(DEFAULT_PROJECT_APPEARANCE)
  const [addingState, setAddingState] = createSignal<ProjectAddingState>({
    _tag: "WaitingForTheUser",
  })

  const initWithLook = (folder: typeof FolderEntry.Type) =>
    daemon["project.init"]({
      path: folder.path,
      name: name().trim(),
      appearance: appearance(),
      makeRepositoryAndFirstCommitIfMissing: true,
    })

  const addProject = () => {
    const current = step()
    if (current._tag !== "ChoosingLook" || addingState()._tag === "Adding") return
    setAddingState({ _tag: "Adding" })
    void askDaemon(
      Effect.match(initWithLook(current.folder), {
        onSuccess: () => {
          setAddingState({ _tag: "WaitingForTheUser" })
          onAdded()
        },
        onFailure: (error) => {
          if (error._tag === "ForgeRepoNameTaken") {
            setName(error.suggested)
            setAddingState({ _tag: "NameTaken", takenRepo: error.repo })
            return
          }
          setAddingState({ _tag: "AddFailed", reason: daemonErrorMessage(error) })
        },
      }),
    )
  }

  return {
    step,
    browsedFolder,
    openFolder: (path) => {
      setChosenFolder(undefined)
      setBrowsedFolder(path)
    },
    chosenFolder,
    chooseFolder: (folder) => setChosenFolder(folder),
    useChosenFolder: () => {
      const folder = chosenFolder()
      if (folder === undefined) return
      setName(folder.name)
      setAddingState({ _tag: "WaitingForTheUser" })
      setStep({ _tag: "ChoosingLook", folder })
    },
    goBackToFolders: () => setStep({ _tag: "ChoosingFolder" }),
    name,
    setName,
    appearance,
    setAppearance,
    addingState,
    addProject,
  }
}
