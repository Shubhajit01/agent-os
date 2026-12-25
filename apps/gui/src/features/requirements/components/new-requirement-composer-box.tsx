import type { ProjectId, RequirementId } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { createNewRequirementChoices } from "../api/new-requirement-choices.ts"
import { createNewRequirementComposer } from "../stores/new-requirement-composer.ts"

/**
 * Home's chat box at the bottom: the user says what they want built, picks the project, and the
 * new draft opens in its panel, where the chat with the agent goes on.
 */
export function NewRequirementComposerBox(props: {
  openNewRequirement: (project: ProjectId, requirement: RequirementId, firstMessage: string) => void
  /** `true`: the cursor starts in the box ("New requirement" on the Requirements page). */
  focusAtStart: boolean
  onFocusedAtStart: () => void
}) {
  const choices = createNewRequirementChoices()
  const composer = createNewRequirementComposer(props.openNewRequirement)
  const projectForNewRequirement = () => composer.pickedProject() ?? choices().projects[0]?.id
  const send = () => {
    const project = projectForNewRequirement()
    if (project !== undefined) composer.createRequirement(project)
  }
  const focusOnceShown = (textBox: HTMLTextAreaElement) => {
    if (!props.focusAtStart) return
    requestAnimationFrame(() => {
      textBox.focus()
      props.onFocusedAtStart()
    })
  }
  return (
    <Loading>
      <Show when={choices().projects.length > 0}>
        <form
          class="sticky bottom-4 flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white px-4 pt-4 pb-3 shadow-lg"
          onSubmit={(event) => {
            event.preventDefault()
            send()
          }}
        >
          <label for="new-requirement-text" class="sr-only">
            Say what you want built
          </label>
          <textarea
            id="new-requirement-text"
            ref={focusOnceShown}
            rows={2}
            placeholder="Say what you want built…"
            class="resize-none bg-transparent text-base outline-none"
            value={composer.draftText()}
            onInput={(event) => composer.changeDraftText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault()
                send()
              }
            }}
          />
          <div class="flex flex-wrap items-center gap-2">
            <label for="new-requirement-project" class="sr-only">
              Project
            </label>
            <select
              id="new-requirement-project"
              class="h-9 rounded-2xl border border-zinc-200 bg-white px-3 text-sm hover:bg-zinc-100"
              value={projectForNewRequirement()}
              onChange={(event) => composer.pickProject(event.currentTarget.value as ProjectId)}
            >
              <For each={choices().projects} keyed={(project) => project.id}>
                {(project) => <option value={project().id}>{project().name}</option>}
              </For>
            </select>
            <span class="flex h-9 items-center rounded-2xl border border-zinc-200 px-3 text-sm text-zinc-600">
              {choices().agentName ?? "No agent yet"}
            </span>
            <Show when={composer.composerState()._tag === "CreateFailed"}>
              <span class="text-xs text-red-700" role="alert">
                The requirement was not added. Try again.
              </span>
            </Show>
            <span class="grow" />
            <button
              type="submit"
              aria-label="Send"
              disabled={
                choices().agentName === undefined ||
                composer.draftText().trim() === "" ||
                composer.composerState()._tag === "CreatingRequirement"
              }
              class="flex size-10 items-center justify-center rounded-full bg-zinc-900 text-white disabled:opacity-50"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              >
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            </button>
          </div>
        </form>
      </Show>
    </Loading>
  )
}
