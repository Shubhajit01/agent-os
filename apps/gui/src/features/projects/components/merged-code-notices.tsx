import type { ProjectId } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import { GuideCard, GuideCardFocus } from "@/ui/guide-card.tsx"
import type { ProjectWithMergedCodeToGet } from "../api/projects-with-merged-code-to-get.ts"
import { createMergedCode, type MergedCode } from "../stores/merged-code.ts"
import { missingMergedCodeText, stepBeforeMergedCodeOf } from "../utils/merged-code-words.ts"

function MissingMergedCodeNotice(props: {
  entry: ProjectWithMergedCodeToGet
  mergedCode: MergedCode
}) {
  const project = () => props.entry.project
  const failure = () => {
    const state = props.mergedCode.gettingState()
    return state._tag === "Failed" && state.project === project().id ? state.reason : undefined
  }
  const projectBeingGot = () => {
    const state = props.mergedCode.gettingState()
    return state._tag === "Getting" ? state.project : undefined
  }
  return (
    <GuideCardFocus>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-0 grow flex-col gap-1">
          <span class="text-sm font-medium">{missingMergedCodeText(props.entry)}</span>
          <span class="truncate font-mono text-xs text-zinc-500">{project().path}</span>
        </div>
        <Show when={props.entry.missing._tag === "ReadyToGet"}>
          <Button
            busy={projectBeingGot() === project().id}
            disabled={projectBeingGot() !== undefined}
            onClick={() => props.mergedCode.getMergedCode(project())}
          >
            Get merged code
          </Button>
        </Show>
      </div>
      <Show when={stepBeforeMergedCodeOf(props.entry.missing)}>
        {(step) => (
          <div class="flex flex-col gap-2">
            <span class="text-sm text-zinc-600">{step().reason}</span>
            <CommandText command={step().command} />
          </div>
        )}
      </Show>
      <Show when={failure()}>{(reason) => <AlertText>{reason()}</AlertText>}</Show>
    </GuideCardFocus>
  )
}

/**
 * Agents merge on the forge, so merged code is not in the user's folder until they get it. A card
 * when `project`'s folder misses some; nothing when it has it all.
 */
export function MergedCodeNotices(props: { project: ProjectId }) {
  const mergedCode = createMergedCode()
  const projectToGet = () =>
    mergedCode.projectsToGet().filter((entry) => entry.project.id === props.project)
  /** Until the next merge: then its card is back. */
  const folderWithAllMergedCode = () => {
    const state = mergedCode.gettingState()
    if (state._tag !== "InFolder") return undefined
    const missesCodeAgain = projectToGet().some((entry) => entry.project.path === state.folder)
    return missesCodeAgain ? undefined : state.folder
  }
  return (
    <>
      <Show when={folderWithAllMergedCode()}>
        {(folder) => (
          <p class="text-sm text-zinc-600" role="status">
            The merged code is now in {folder()}.
          </p>
        )}
      </Show>
      <Show when={projectToGet().length > 0}>
        <GuideCard>
          <For each={projectToGet()} keyed={(entry) => entry.project.id}>
            {(entry) => <MissingMergedCodeNotice entry={entry()} mergedCode={mergedCode} />}
          </For>
        </GuideCard>
      </Show>
    </>
  )
}
