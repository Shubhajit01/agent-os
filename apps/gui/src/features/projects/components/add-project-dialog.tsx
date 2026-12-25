import type { FolderEntry } from "@agent-os/domain"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, IconButton, RowButton } from "@/ui/button.tsx"
import { Dialog, DialogHeader } from "@/ui/dialog.tsx"
import { Field, FieldDescription, FieldLabel } from "@/ui/field.tsx"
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

function FolderRow(props: { folder: typeof FolderEntry.Type; adding: ProjectAdding }) {
  return (
    <li>
      <RowButton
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
      </RowButton>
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
      <Loading
        fallback={
          <LoadingPlaceholder label="Loading folders" class="flex flex-col gap-2">
            <Skeleton class="h-8 w-2/3" />
            <div class="flex h-80 flex-col gap-0.5">
              <For each={[1, 2, 3, 4, 5, 6]}>{() => <Skeleton class="my-1.5 h-6" />}</For>
            </div>
          </LoadingPlaceholder>
        }
      >
        <Show
          when={listedFolders(listing())}
          fallback={
            <p class="h-[22rem] text-sm text-red-700" role="alert">
              {notReadableReason(listing())}
            </p>
          }
        >
          {(shown) => (
            <div class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <IconButton
                  label="Up one folder"
                  disabled={shown().parent === undefined}
                  onClick={() => {
                    const parent = shown().parent
                    if (parent !== undefined) props.adding.openFolder(parent)
                  }}
                >
                  <SolarIcon name="folder-up" size={18} />
                </IconButton>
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
          <AlertText tone="warning">{repo()} exists on the forge. Here is a free name.</AlertText>
        )}
      </Match>
      <Match when={props.adding.addingState()._tag === "AddFailed"}>
        <AlertText>Not added: {addFailureReason(props.adding.addingState())}</AlertText>
      </Match>
    </Switch>
  )
}

function LookStep(props: { adding: ProjectAdding; repoPath: string }) {
  const adding = () => props.adding.addingState()._tag === "Adding"
  return (
    <div class="flex flex-col gap-8">
      <Field>
        <FieldLabel>Name</FieldLabel>
        <InputGroup>
          <ProjectIcon appearance={props.adding.appearance()} size={20} />
          <Input value={props.adding.name()} onValueChange={(name) => props.adding.setName(name)} />
          <span class="truncate font-mono text-xs text-zinc-500">{props.repoPath}</span>
        </InputGroup>
        <FieldDescription>Also the name of its repo on the forge.</FieldDescription>
      </Field>
      <ProjectLookPicker
        appearance={props.adding.appearance()}
        onChange={(appearance) => props.adding.setAppearance(appearance)}
      />
      <div class="flex items-center gap-2">
        <AddingNote adding={props.adding} />
        <span class="grow" />
        <Button
          variant="quiet"
          disabled={adding()}
          onClick={() => props.adding.goBackToRepoFolders()}
        >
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

const chosenRepo = (step: AddProjectStep) => (step._tag === "ChoosingLook" ? step.repo : undefined)

/**
 * The "Add a project" dialog: step 1 picks a git repo folder, step 2 its name, color and icon.
 * `onAdded` runs once the project is added; the caller closes the dialog.
 */
export function AddProjectDialog(props: { onClose: () => void; onAdded: () => void }) {
  const adding = createProjectAdding(() => props.onAdded())
  return (
    <Dialog open closeOnOutsidePress={false} onClose={() => props.onClose()}>
      <Switch>
        <Match when={adding.step()._tag === "ChoosingRepoFolder"}>
          <DialogHeader overline="Add a project · step 1 of 2" title="Which repo?" />
          <RepoFolderStep adding={adding} />
        </Match>
        <Match when={chosenRepo(adding.step())}>
          {(repo) => (
            <>
              <DialogHeader
                overline="Add a project · step 2 of 2"
                title="How it looks in the sidebar"
              />
              <LookStep adding={adding} repoPath={repo().path} />
            </>
          )}
        </Match>
      </Switch>
    </Dialog>
  )
}
