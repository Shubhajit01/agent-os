import type { FolderEntry, ProjectAppearance } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { DEFAULT_PROJECT_APPEARANCE } from "@/components/icons/project-icon.tsx"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where "Add a project" is: step 1 picks the repo folder, step 2 its name and look. */
export type AddProjectStep =
  | { readonly _tag: "ChoosingRepoFolder" }
  | { readonly _tag: "ChoosingLook"; readonly repo: typeof FolderEntry.Type }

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
  readonly openFolder: (path: string) => void
  /** Goes to step 2 with the repo folder's name as the project name. */
  readonly chooseRepo: (repo: typeof FolderEntry.Type) => void
  readonly goBackToRepoFolders: () => void
  readonly name: Accessor<string>
  readonly setName: (name: string) => void
  readonly appearance: Accessor<ProjectAppearance>
  readonly setAppearance: (appearance: ProjectAppearance) => void
  readonly addingState: Accessor<ProjectAddingState>
  /**
   * `project.init`, then `project.setAppearance`. A name taken on the forge puts the daemon's
   * free name in the name field, for the user to check and add again.
   */
  readonly addProject: () => void
}

const HOME_FOLDER = "~"

const messageOf = (error: { readonly _tag: string; readonly message?: string }) =>
  error.message ?? "The daemon did not answer."

/** "Add a project": its two steps, and the call that adds it. `onAdded` runs once it is added. */
export function createProjectAdding(
  onAdded: (project: typeof ProjectSummary.Type) => void,
): ProjectAdding {
  const daemon = useDaemonClient()
  const [step, setStep] = createSignal<AddProjectStep>({ _tag: "ChoosingRepoFolder" })
  const [browsedFolder, setBrowsedFolder] = createSignal(HOME_FOLDER)
  const [name, setName] = createSignal("")
  const [appearance, setAppearance] = createSignal<ProjectAppearance>(DEFAULT_PROJECT_APPEARANCE)
  const [addingState, setAddingState] = createSignal<ProjectAddingState>({
    _tag: "WaitingForTheUser",
  })

  const initThenSetAppearance = (repo: typeof FolderEntry.Type) =>
    Effect.gen(function* () {
      const project = yield* daemon["project.init"]({ path: repo.path, name: name().trim() })
      yield* daemon["project.setAppearance"]({ project: project.id, appearance: appearance() })
      return project
    })

  const addProject = () => {
    const current = step()
    if (current._tag !== "ChoosingLook" || addingState()._tag === "Adding") return
    setAddingState({ _tag: "Adding" })
    void askDaemon(
      Effect.match(initThenSetAppearance(current.repo), {
        onSuccess: (project) => {
          setAddingState({ _tag: "WaitingForTheUser" })
          onAdded(project)
        },
        onFailure: (error) => {
          if (error._tag === "ForgeRepoNameTaken") {
            setName(error.suggested)
            setAddingState({ _tag: "NameTaken", takenRepo: error.repo })
            return
          }
          setAddingState({ _tag: "AddFailed", reason: messageOf(error) })
        },
      }),
    )
  }

  return {
    step,
    browsedFolder,
    openFolder: (path) => setBrowsedFolder(path),
    chooseRepo: (repo) => {
      setName(repo.name)
      setAddingState({ _tag: "WaitingForTheUser" })
      setStep({ _tag: "ChoosingLook", repo })
    },
    goBackToRepoFolders: () => setStep({ _tag: "ChoosingRepoFolder" }),
    name,
    setName,
    appearance,
    setAppearance,
    addingState,
    addProject,
  }
}
