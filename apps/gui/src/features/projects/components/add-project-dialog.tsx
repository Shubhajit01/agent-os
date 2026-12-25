import type { FolderEntry } from "@agent-os/domain"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { SolarIcon } from "@/components/icons/icon-drawings.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { createFolderListing, type FolderListingResult } from "../api/folder-listing.ts"
import {
  type AddProjectStep,
  createProjectAdding,
  type ProjectAdding,
  type ProjectAddingState,
} from "../stores/project-adding.ts"

const QUIET_BUTTON = "h-8 rounded-lg px-3 text-sm text-zinc-600 hover:bg-zinc-100"
const MAIN_BUTTON =
  "h-8 rounded-lg bg-zinc-900 px-3 text-sm font-medium whitespace-nowrap text-white disabled:opacity-40"

function DialogHeader(props: { step: string; title: string; onClose: () => void }) {
  return (
    <div class="flex items-start gap-4">
      <div class="flex grow flex-col gap-1">
        <span class="text-xs text-zinc-500">Add a project · {props.step}</span>
        <h2 id="add-project-title" class="text-2xl font-semibold tracking-tight">
          {props.title}
        </h2>
      </div>
      <button
        type="button"
        aria-label="Close"
        class="flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
        onClick={() => props.onClose()}
      >
        <SolarIcon name="close" />
      </button>
    </div>
  )
}

function FolderRow(props: { folder: typeof FolderEntry.Type; adding: ProjectAdding }) {
  return (
    <li>
      <button
        type="button"
        class="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-zinc-50"
        onClick={() =>
          props.folder.isGitRepo
            ? props.adding.chooseRepo(props.folder)
            : props.adding.openFolder(props.folder.path)
        }
      >
        <span class="text-zinc-400">
          <SolarIcon name="folder" size={18} />
        </span>
        <span class="grow truncate">{props.folder.name}</span>
        <Show when={props.folder.isGitRepo}>
          <span class="font-mono text-xs text-zinc-500">git repo</span>
        </Show>
      </button>
    </li>
  )
}

const listedFolders = (result: FolderListingResult) =>
  result._tag === "Listed" ? result.listing : undefined

const notReadableReason = (result: FolderListingResult) =>
  result._tag === "NotReadable" ? result.reason : ""

function RepoFolderStep(props: { adding: ProjectAdding }) {
  const listing = createFolderListing(props.adding.browsedFolder)
  return (
    <div class="flex flex-col gap-4">
      <p class="text-sm text-zinc-600">
        Pick the git repo the agents work on. Folders that are repos say so.
      </p>
      <Loading fallback={<p class="h-80 text-sm text-zinc-500">Loading folders</p>}>
        <Show
          when={listedFolders(listing())}
          fallback={
            <p class="h-80 text-sm text-red-700" role="alert">
              {notReadableReason(listing())}
            </p>
          }
        >
          {(shown) => (
            <div class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Up one folder"
                  class="flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
                  disabled={shown().parent === undefined}
                  onClick={() => {
                    const parent = shown().parent
                    if (parent !== undefined) props.adding.openFolder(parent)
                  }}
                >
                  <SolarIcon name="folder-up" size={18} />
                </button>
                <span class="truncate font-mono text-xs text-zinc-500">{shown().path}</span>
              </div>
              <ul class="flex h-80 flex-col gap-0.5 overflow-y-auto">
                <For
                  each={shown().folders}
                  fallback={<li class="px-3 text-sm text-zinc-500">No folders here.</li>}
                >
                  {(folder) => <FolderRow folder={folder} adding={props.adding} />}
                </For>
              </ul>
            </div>
          )}
        </Show>
      </Loading>
    </div>
  )
}

const takenRepo = (state: ProjectAddingState) =>
  state._tag === "NameTaken" ? state.takenRepo : undefined

const addFailureReason = (state: ProjectAddingState) =>
  state._tag === "AddFailed" ? state.reason : ""

function AddingNote(props: { adding: ProjectAdding }) {
  return (
    <Switch fallback={<span class="text-xs text-zinc-500">You can change this later.</span>}>
      <Match when={takenRepo(props.adding.addingState())}>
        {(repo) => (
          <span class="text-xs text-amber-700" role="alert">
            {repo()} exists on the forge. Here is a free name.
          </span>
        )}
      </Match>
      <Match when={props.adding.addingState()._tag === "AddFailed"}>
        <span class="text-xs text-red-700" role="alert">
          Not added: {addFailureReason(props.adding.addingState())}
        </span>
      </Match>
    </Switch>
  )
}

function LookStep(props: { adding: ProjectAdding; repoPath: string }) {
  const adding = () => props.adding.addingState()._tag === "Adding"
  return (
    <div class="flex flex-col gap-8">
      <div class="flex flex-col gap-2">
        <label for="add-project-name" class="text-sm font-medium">
          Name
        </label>
        <div class="flex min-h-12 items-center gap-3 rounded-2xl border border-zinc-200 px-4">
          <ProjectIcon appearance={props.adding.appearance()} size={20} />
          <input
            id="add-project-name"
            class="h-11 min-w-0 grow bg-transparent outline-none"
            value={props.adding.name()}
            onInput={(event) => props.adding.setName(event.currentTarget.value)}
          />
          <span class="truncate font-mono text-xs text-zinc-500">{props.repoPath}</span>
        </div>
        <span class="text-xs text-zinc-500">Also the name of its repo on the forge.</span>
      </div>
      <ProjectLookPicker
        name="add-project"
        appearance={props.adding.appearance()}
        onChange={(appearance) => props.adding.setAppearance(appearance)}
      />
      <div class="flex items-center gap-2">
        <AddingNote adding={props.adding} />
        <span class="grow" />
        <button
          type="button"
          class={QUIET_BUTTON}
          disabled={adding()}
          onClick={() => props.adding.goBackToRepoFolders()}
        >
          Back
        </button>
        <button
          type="button"
          class={MAIN_BUTTON}
          disabled={adding() || props.adding.name().trim() === ""}
          onClick={() => props.adding.addProject()}
        >
          {adding() ? "Adding" : "Add project"}
        </button>
      </div>
    </div>
  )
}

const chosenRepo = (step: AddProjectStep) => (step._tag === "ChoosingLook" ? step.repo : undefined)

/**
 * The "Add a project" dialog: step 1 picks a git repo folder, step 2 its name, color and icon.
 * `onAdded` runs once the project is added; the caller closes the dialog.
 */
export function AddProjectDialog(props: { onClose: () => void; onAdded: () => void }) {
  const adding = createProjectAdding(() => props.onAdded())
  const showAsModal = (dialog: HTMLDialogElement) => {
    requestAnimationFrame(() => {
      if (!dialog.open) dialog.showModal()
    })
  }
  return (
    <dialog
      ref={showAsModal}
      aria-labelledby="add-project-title"
      class="m-auto w-[min(520px,calc(100%-32px))] rounded-2xl bg-white p-8 text-zinc-900 shadow-2xl backdrop:bg-zinc-900/25"
      onCancel={(event) => {
        event.preventDefault()
        props.onClose()
      }}
    >
      <div class="flex flex-col gap-8">
        <Switch>
          <Match when={adding.step()._tag === "ChoosingRepoFolder"}>
            <DialogHeader step="step 1 of 2" title="Which repo?" onClose={() => props.onClose()} />
            <RepoFolderStep adding={adding} />
          </Match>
          <Match when={chosenRepo(adding.step())}>
            {(repo) => (
              <>
                <DialogHeader
                  step="step 2 of 2"
                  title="How it looks in the sidebar"
                  onClose={() => props.onClose()}
                />
                <LookStep adding={adding} repoPath={repo().path} />
              </>
            )}
          </Match>
        </Switch>
      </div>
    </dialog>
  )
}
