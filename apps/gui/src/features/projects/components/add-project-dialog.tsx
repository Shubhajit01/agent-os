import type { FolderEntry, FolderListing, FolderUse, ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import type { JSX } from "@solidjs/web"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { createNearListEnd } from "@/lib/near-list-end.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, IconButton, RowButton } from "@/ui/button.tsx"
import { Dialog, DialogHeader } from "@/ui/dialog.tsx"
import { Field, FieldLabel } from "@/ui/field.tsx"
import { Input, InputGroup } from "@/ui/input.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createDelayedPendingLook } from "@/ui/spin-delay.ts"
import {
  createFolderListing,
  createOpenFolderUse,
  type FolderListingResult,
  type OpenFolderUseResult,
} from "../api/folder-listing.ts"
import { createMoreFolderPages } from "../stores/more-folder-pages.ts"
import {
  type AddProjectStep,
  createProjectAdding,
  type ProjectAdding,
  type ProjectAddingState,
} from "../stores/project-adding.ts"
import { folderNameOf, folderPathCrumbs } from "../utils/folder-path-crumbs.ts"

function FolderRow(props: { folder: typeof FolderEntry.Type; adding: ProjectAdding }) {
  return (
    <li>
      <RowButton onClick={() => props.adding.openFolder(props.folder.path)}>
        <span class={props.folder.isGitRepo ? "text-zinc-900" : "text-zinc-400"}>
          <SolarIcon name={props.folder.isGitRepo ? "folder-git" : "folder"} size={18} />
        </span>
        <span class="grow truncate">{props.folder.name}</span>
        <Show when={props.folder.isGitRepo}>
          <span class="text-xs text-zinc-500">Repository</span>
        </Show>
        <span class="text-zinc-400">
          <SolarIcon name="chevron-right" size={16} />
        </span>
      </RowButton>
    </li>
  )
}

/** A folder that is already a project: in the list with the project's icon, but not to open or add. */
function ProjectFolderRow(props: {
  folder: typeof FolderEntry.Type
  project: typeof ProjectSummary.Type
}) {
  return (
    <li>
      <RowButton disabled>
        <ProjectIcon appearance={props.project.appearance} size={18} />
        <span class="grow truncate text-zinc-500">{props.folder.name}</span>
        <span class="text-xs text-zinc-500">Added as {props.project.name}</span>
      </RowButton>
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

function OpenFolderNote(props: { children: JSX.Element }) {
  return (
    <p class="flex gap-2 text-sm text-zinc-600">
      <span class="mt-0.5 shrink-0 text-zinc-400">
        <SolarIcon name="info" size={16} />
      </span>
      <span>{props.children}</span>
    </p>
  )
}

/** What the open folder can be used for, and the one action that does it. */
function OpenFolderUseAndAction(props: {
  listing: FolderListing
  use: FolderUse
  adding: ProjectAdding
}) {
  const use = () => props.use
  const name = () => folderNameOf(props.listing.path)
  const useThisFolder = (
    <Button
      variant="primary"
      disabled={!canBeAdded(use())}
      onClick={() => props.adding.useFolder(openFolderEntry(props.listing, use()))}
    >
      Use this folder
    </Button>
  )
  return (
    <>
      <Switch>
        <Match when={use()._tag === "MakingItARepository"}>
          <OpenFolderNote>
            {name()} is not a repository yet. When you add it, Agent OS makes it one and commits its
            files, except secret files such as .env and keys.
          </OpenFolderNote>
        </Match>
        <Match when={projectOfTheOpenFolder(use())}>
          {(projectName) => (
            <OpenFolderNote>
              {name()} is already the project {projectName()}.
            </OpenFolderNote>
          )}
        </Match>
        <Match when={fileLimitOfTheOpenFolder(use())}>
          {(fileLimit) => (
            <OpenFolderNote>
              {name()} has more than {fileLimit().toLocaleString("en")} files, so it cannot become a
              repository. Open a smaller folder, or add a .gitignore for the files to leave out.
            </OpenFolderNote>
          )}
        </Match>
        <Match when={use()._tag === "HoldsRepositories"}>
          <OpenFolderNote>
            {name()} has repositories in it, so it cannot become a repository. Open the folder you
            want to add.
          </OpenFolderNote>
        </Match>
        <Match when={repositoryAroundTheOpenFolder(use())}>
          {(repository) => (
            <OpenFolderNote>
              {name()} is inside the repository {folderNameOf(repository())}. Add the repository as
              a project.
            </OpenFolderNote>
          )}
        </Match>
      </Switch>
      <div class="flex justify-end">
        <Show when={repositoryAroundTheOpenFolder(use())} fallback={useThisFolder}>
          {(repository) => (
            <Button variant="primary" onClick={() => props.adding.openFolder(repository())}>
              Open {folderNameOf(repository())}
            </Button>
          )}
        </Show>
      </div>
    </>
  )
}

const repositoryAroundTheOpenFolder = (use: FolderUse) =>
  use._tag === "InsideRepository" ? use.repository : undefined

const projectOfTheOpenFolder = (use: FolderUse) =>
  use._tag === "AlreadyAProject" ? use.projectName : undefined

const fileLimitOfTheOpenFolder = (use: FolderUse) =>
  use._tag === "TooManyFiles" ? use.fileLimit : undefined

const canBeAdded = (use: FolderUse) =>
  use._tag === "UsingTheRepository" || use._tag === "MakingItARepository"

/** The open folder as a folder of the list, for "Use this folder". */
const openFolderEntry = (listing: FolderListing, use: FolderUse): typeof FolderEntry.Type => ({
  name: folderNameOf(listing.path),
  path: listing.path,
  isGitRepo: use._tag === "UsingTheRepository",
})

const listedFolders = (result: FolderListingResult) =>
  result._tag === "Listed" ? result : undefined

const notReadableReason = (result: FolderListingResult) =>
  result._tag === "NotReadable" ? result.reason : ""

const FOLDER_FRAME = "flex flex-col overflow-hidden rounded-xl border border-zinc-200"

function FolderListRows(props: {
  listing: FolderListing
  projectsByPath: ReadonlyMap<string, typeof ProjectSummary.Type>
  adding: ProjectAdding
}) {
  const pages = createMoreFolderPages(() => props.listing)
  const nearEnd = createNearListEnd(() => pages.loadNextPage())
  const showsLoadingNextPage = createDelayedPendingLook(
    () => pages.nextPageState()._tag === "LoadingNextPage",
  )
  return (
    <ul ref={nearEnd.setList} class="flex h-72 flex-col gap-0.5 overflow-y-auto p-2">
      <For
        each={pages.folders()}
        keyed={(folder) => folder.path}
        fallback={<li class="px-3 py-2 text-sm text-zinc-500">No folders here.</li>}
      >
        {(folder) => (
          <Show
            when={props.projectsByPath.get(folder().path)}
            fallback={<FolderRow folder={folder()} adding={props.adding} />}
          >
            {(project) => <ProjectFolderRow folder={folder()} project={project()} />}
          </Show>
        )}
      </For>
      <Show
        when={pages.nextPageState()._tag === "WaitingForTheUserToScroll" && pages.folders().length}
        keyed
      >
        <li ref={nearEnd.setEnd} aria-hidden="true" class="h-px shrink-0" />
      </Show>
      <Show when={showsLoadingNextPage()}>
        <li class="flex flex-col gap-1 px-3 py-1">
          <LoadingPlaceholder label="Loading more folders" class="flex flex-col gap-2">
            <Skeleton class="h-6" />
            <Skeleton class="h-6" />
          </LoadingPlaceholder>
        </li>
      </Show>
      <Show when={pages.nextPageState()._tag === "NextPageFailed"}>
        <li class="flex items-center justify-between gap-3 px-3 py-2">
          <AlertText>More folders did not load.</AlertText>
          <Button variant="quiet" onClick={() => pages.loadNextPage()}>
            Try again
          </Button>
        </li>
      </Show>
    </ul>
  )
}

function FolderStep(props: { adding: ProjectAdding }) {
  const listing = createFolderListing(props.adding.browsedFolder)
  return (
    <Loading
      fallback={
        <LoadingPlaceholder label="Loading folders" class={FOLDER_FRAME}>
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
          <p class={`${FOLDER_FRAME} h-84 p-4 text-sm text-red-700`} role="alert">
            {notReadableReason(listing())}
          </p>
        }
      >
        {(shown) => (
          <div class="flex flex-col gap-6">
            <div class={FOLDER_FRAME}>
              <FolderLocation listing={shown().listing} adding={props.adding} />
              <FolderListRows
                listing={shown().listing}
                projectsByPath={shown().projectsByPath}
                adding={props.adding}
              />
            </div>
            <OpenFolderCheck listing={shown().listing} adding={props.adding} />
          </div>
        )}
      </Show>
    </Loading>
  )
}

/** The open folder's note and action, after its own check, so the list never waits for it. */
function OpenFolderCheck(props: { listing: FolderListing; adding: ProjectAdding }) {
  const check = createOpenFolderUse(() => props.listing.path)
  return (
    <Loading
      on={props.listing.path}
      fallback={
        <LoadingPlaceholder label="Checking the folder" class="flex flex-col gap-6">
          <Skeleton class="h-5 w-3/4" />
          <div class="flex justify-end">
            <Skeleton class="h-8 w-32" />
          </div>
        </LoadingPlaceholder>
      }
    >
      <Show
        when={checkedUse(check())}
        fallback={<AlertText>{notCheckedReason(check())}</AlertText>}
      >
        {(use) => (
          <OpenFolderUseAndAction listing={props.listing} use={use()} adding={props.adding} />
        )}
      </Show>
    </Loading>
  )
}

const checkedUse = (result: OpenFolderUseResult) =>
  result._tag === "Checked" ? result.use : undefined

const notCheckedReason = (result: OpenFolderUseResult) =>
  result._tag === "NotChecked" ? result.reason : ""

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

function AddProjectSteps(props: { onAdded: (project: ProjectId) => void }) {
  const adding = createProjectAdding((project) => props.onAdded(project))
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
 * starts at step 1 each time it opens. `onAdded` gets the new project once it is added; the caller closes
 * the dialog.
 */
export function AddProjectDialog(props: {
  open: boolean
  onClose: () => void
  onAdded: (project: ProjectId) => void
}) {
  return (
    <Dialog open={props.open} closeOnOutsidePress={false} onClose={() => props.onClose()}>
      <AddProjectSteps onAdded={props.onAdded} />
    </Dialog>
  )
}
