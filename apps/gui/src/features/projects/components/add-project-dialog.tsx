import type { FolderEntry, FolderListing } from "@agent-os/domain"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, IconButton, RowButton } from "@/ui/button.tsx"
import { Dialog, DialogHeader } from "@/ui/dialog.tsx"
import { Field, FieldLabel } from "@/ui/field.tsx"
import { Input, InputGroup } from "@/ui/input.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createFolderListing, type FolderListingResult } from "../api/folder-listing.ts"
import {
  type AddProjectStep,
  createProjectAdding,
  type ProjectAdding,
  type ProjectAddingState,
} from "../stores/project-adding.ts"
import { foldersWithRepositoriesFirst } from "../utils/folder-order.ts"
import { folderPathCrumbs } from "../utils/folder-path-crumbs.ts"

function FolderRow(props: { folder: typeof FolderEntry.Type; adding: ProjectAdding }) {
  const isChosen = () => props.adding.chosenFolder()?.path === props.folder.path
  const openFolder = () => props.adding.openFolder(props.folder.path)
  return (
    <li class="flex items-center gap-1">
      <RowButton
        aria-pressed={isChosen() ? "true" : "false"}
        onClick={() => props.adding.chooseFolder(props.folder)}
        onDblClick={() => (props.folder.isGitRepo ? props.adding.useChosenFolder() : openFolder())}
      >
        <span class={props.folder.isGitRepo ? "text-zinc-900" : "text-zinc-400"}>
          <SolarIcon name={props.folder.isGitRepo ? "folder-git" : "folder"} size={18} />
        </span>
        <span class="grow truncate">{props.folder.name}</span>
        <Show when={props.folder.isGitRepo}>
          <span class="text-xs text-zinc-500">Repository</span>
        </Show>
        <Show when={isChosen()}>
          <SolarIcon name="check" size={16} />
        </Show>
      </RowButton>
      <Show when={!props.folder.isGitRepo} fallback={<span class="size-8 shrink-0" />}>
        <IconButton label={`Open ${props.folder.name}`} onClick={openFolder}>
          <SolarIcon name="chevron-right" size={16} />
        </IconButton>
      </Show>
    </li>
  )
}

/** Where the picker is: the folder above, then the folders of the path, the last one bold. */
function FolderLocation(props: { listing: FolderListing; adding: ProjectAdding }) {
  const crumbs = () => folderPathCrumbs(props.listing.path)
  return (
    <div class="flex h-12 items-center gap-1 border-b border-zinc-100 px-2">
      <IconButton
        label="Up one folder"
        disabled={props.listing.parent === undefined}
        onClick={() => {
          const parent = props.listing.parent
          if (parent !== undefined) props.adding.openFolder(parent)
        }}
      >
        <SolarIcon name="folder-up" size={16} />
      </IconButton>
      <nav aria-label="Folder path" class="flex min-w-0 items-center text-sm">
        <For each={crumbs()}>
          {(crumb, index) => (
            <>
              <Show when={index() > 0 && crumbs()[index() - 1]?.path !== "/"}>
                <span class="shrink-0 text-zinc-300">
                  <SolarIcon name="chevron-right" size={12} />
                </span>
              </Show>
              <Show
                when={crumb.path !== props.listing.path}
                fallback={<span class="shrink-0 px-1.5 font-medium">{crumb.name}</span>}
              >
                <Button
                  variant="quiet"
                  class="h-7 max-w-40 min-w-0 shrink px-1.5"
                  onClick={() => props.adding.openFolder(crumb.path)}
                >
                  <span class="truncate">{crumb.name}</span>
                </Button>
              </Show>
            </>
          )}
        </For>
      </nav>
    </div>
  )
}

/** For a plain folder: what "Use this folder" leads to, before the user goes on. */
function PlainFolderNote(props: { adding: ProjectAdding }) {
  return (
    <Show when={props.adding.chosenFolder()?.isGitRepo === false && props.adding.chosenFolder()}>
      {(folder) => (
        <p class="flex gap-2 text-sm text-zinc-600">
          <span class="mt-0.5 shrink-0 text-zinc-400">
            <SolarIcon name="info" size={16} />
          </span>
          <span>
            {folder().name} is not a repository yet. When you add it, Agent OS makes it one and
            commits its files, except secret files such as .env and keys.
          </span>
        </p>
      )}
    </Show>
  )
}

const listedFolders = (result: FolderListingResult) =>
  result._tag === "Listed" ? result.listing : undefined

const notReadableReason = (result: FolderListingResult) =>
  result._tag === "NotReadable" ? result.reason : ""

function FolderStep(props: { adding: ProjectAdding }) {
  const listing = createFolderListing(props.adding.browsedFolder)
  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-col overflow-hidden rounded-xl border border-zinc-200">
        <Loading
          fallback={
            <LoadingPlaceholder label="Loading folders" class="flex flex-col">
              <div class="flex h-12 items-center border-b border-zinc-100 px-3">
                <Skeleton class="h-5 w-1/2" />
              </div>
              <div class="flex h-72 flex-col gap-1 p-2">
                <For each={[1, 2, 3, 4, 5, 6]}>{() => <Skeleton class="my-2 h-6" />}</For>
              </div>
            </LoadingPlaceholder>
          }
        >
          <Show
            when={listedFolders(listing())}
            fallback={
              <p class="h-84 p-4 text-sm text-red-700" role="alert">
                {notReadableReason(listing())}
              </p>
            }
          >
            {(shown) => (
              <>
                <FolderLocation listing={shown()} adding={props.adding} />
                <ul class="flex h-72 flex-col gap-0.5 overflow-y-auto p-2">
                  <For
                    each={foldersWithRepositoriesFirst(shown().folders)}
                    fallback={<li class="px-3 py-2 text-sm text-zinc-500">No folders here.</li>}
                  >
                    {(folder) => <FolderRow folder={folder} adding={props.adding} />}
                  </For>
                </ul>
              </>
            )}
          </Show>
        </Loading>
      </div>
      <PlainFolderNote adding={props.adding} />
      <div class="flex justify-end">
        <Button
          variant="primary"
          disabled={props.adding.chosenFolder() === undefined}
          onClick={() => props.adding.useChosenFolder()}
        >
          Use this folder
        </Button>
      </div>
    </div>
  )
}

const takenRepo = (state: ProjectAddingState) =>
  state._tag === "NameTaken" ? state.takenRepo : undefined

const addFailureReason = (state: ProjectAddingState) =>
  state._tag === "AddFailed" ? state.reason : ""

function AddingNote(props: { adding: ProjectAdding }) {
  return (
    <Switch>
      <Match when={takenRepo(props.adding.addingState())}>
        {(repo) => (
          <AlertText tone="warning">{repo()} exists on the forge. Here is a free name.</AlertText>
        )}
      </Match>
      <Match when={props.adding.addingState()._tag === "AddFailed"}>
        <AlertText>Not added: {addFailureReason(props.adding.addingState())}</AlertText>
      </Match>
    </Switch>
  )
}

function LookStep(props: { adding: ProjectAdding; folderPath: string }) {
  const adding = () => props.adding.addingState()._tag === "Adding"
  return (
    <div class="flex flex-col gap-8">
      <Field>
        <FieldLabel>Name</FieldLabel>
        <InputGroup>
          <ProjectIcon appearance={props.adding.appearance()} size={20} />
          <Input value={props.adding.name()} onValueChange={(name) => props.adding.setName(name)} />
          <span class="truncate font-mono text-xs text-zinc-500">{props.folderPath}</span>
        </InputGroup>
      </Field>
      <ProjectLookPicker
        appearance={props.adding.appearance()}
        onChange={(appearance) => props.adding.setAppearance(appearance)}
      />
      <div class="flex items-center gap-2">
        <AddingNote adding={props.adding} />
        <span class="grow" />
        <Button variant="quiet" disabled={adding()} onClick={() => props.adding.goBackToFolders()}>
          Back
        </Button>
        <Button
          variant="primary"
          disabled={adding() || props.adding.name().trim() === ""}
          onClick={() => props.adding.addProject()}
        >
          {adding() ? "Adding" : "Add project"}
        </Button>
      </div>
    </div>
  )
}

const folderOfTheLookStep = (step: AddProjectStep) =>
  step._tag === "ChoosingLook" ? step.folder : undefined

function AddProjectSteps(props: { onAdded: () => void }) {
  const adding = createProjectAdding(() => props.onAdded())
  return (
    <Switch>
      <Match when={adding.step()._tag === "ChoosingFolder"}>
        <DialogHeader title="Choose a project folder" />
        <FolderStep adding={adding} />
      </Match>
      <Match when={folderOfTheLookStep(adding.step())}>
        {(folder) => (
          <>
            <DialogHeader title="Name, icon and color" />
            <LookStep adding={adding} folderPath={folder().path} />
          </>
        )}
      </Match>
    </Switch>
  )
}

/**
 * The "Add a project" dialog: step 1 picks a folder (a git repository, or a plain folder that
 * Agent OS makes one when the project is added), step 2 its name, color and icon. It
 * starts at step 1 each time it opens. `onAdded` runs once the project is added; the caller closes
 * the dialog.
 */
export function AddProjectDialog(props: {
  open: boolean
  onClose: () => void
  onAdded: () => void
}) {
  return (
    <Dialog open={props.open} closeOnOutsidePress={false} onClose={() => props.onClose()}>
      <AddProjectSteps onAdded={props.onAdded} />
    </Dialog>
  )
}
