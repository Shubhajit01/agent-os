import { DEFAULT_AUTONOMY_LEVEL } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import {
  createProjectPermissions,
  type ProjectPermissions,
  titleOfTask,
} from "../api/permission-overviews.ts"
import { createChosenPermissionsProject } from "../stores/chosen-project.ts"
import {
  createPermissionSettingsChange,
  type PermissionSettingsChange,
} from "../stores/permission-settings-change.ts"
import {
  AUTONOMY_LEVEL_CHOICES,
  groupPermissionRules,
  LIMITS_AT_EVERY_LEVEL,
  type PermissionRuleGroup,
} from "../utils/permission-rule-rows.ts"

const GROUP_PILL_CLASS: Record<PermissionRuleGroup["name"], string> = {
  ALLOWED: "bg-green-50 text-green-700",
  DENIED: "bg-red-50 text-red-700",
}

function AutonomyLevelRadios(props: {
  permissions: ProjectPermissions
  change: PermissionSettingsChange
}) {
  return (
    <section aria-labelledby="autonomy-level-heading" class="flex flex-col gap-3">
      <h2 id="autonomy-level-heading" class="text-xl font-semibold">
        Autonomy level
      </h2>
      <div role="radiogroup" aria-labelledby="autonomy-level-heading" class="flex flex-col">
        <For each={AUTONOMY_LEVEL_CHOICES}>
          {(choice) => {
            const isChosen = () => props.permissions.overview.autonomy === choice.level
            return (
              <label class="relative flex cursor-pointer flex-col items-start gap-1 border-t border-zinc-100 py-4 pl-8">
                <input
                  type="radio"
                  name="autonomy-level"
                  class="peer sr-only"
                  checked={isChosen()}
                  disabled={props.change.changeState()._tag === "Saving"}
                  onChange={() =>
                    props.change.chooseAutonomy(props.permissions.project.id, choice.level)
                  }
                />
                <span
                  aria-hidden="true"
                  class={`absolute top-5 left-0 size-4 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-zinc-400 ${
                    isChosen() ? "border-[5px] border-zinc-900" : "border-[1.5px] border-zinc-300"
                  }`}
                />
                <span class="flex items-center gap-2 text-base font-medium">
                  {choice.name}
                  <Show when={choice.level === DEFAULT_AUTONOMY_LEVEL}>
                    <span class="text-xs font-normal text-zinc-500">default</span>
                  </Show>
                </span>
                <span class="text-xs leading-normal text-zinc-600">{choice.meaning}</span>
              </label>
            )
          }}
        </For>
      </div>
    </section>
  )
}

function RulesYouGave(props: {
  permissions: ProjectPermissions
  change: PermissionSettingsChange
}) {
  const groups = () =>
    groupPermissionRules(props.permissions.overview.rules, props.permissions.project.name, (task) =>
      titleOfTask(props.permissions, task),
    )
  return (
    <section aria-labelledby="rules-heading" class="flex flex-col">
      <h2 id="rules-heading" class="mb-2 text-xl font-semibold">
        Rules you gave
      </h2>
      <Show
        when={groups().length > 0}
        fallback={
          <p class="text-sm text-zinc-500">
            No rules yet. "Allow for this task", "Always allow" or "Always deny" on a waiting tool
            call adds one.
          </p>
        }
      >
        <For each={groups()}>
          {(group) => (
            <section aria-label={group.name} class="flex flex-col">
              <div class="flex items-center gap-2 px-1 pt-3 pb-2">
                <span
                  class={`rounded-lg px-2 py-1 text-xs font-semibold tracking-wide ${GROUP_PILL_CLASS[group.name]}`}
                >
                  {group.name}
                </span>
                <span class="text-xs text-zinc-500">
                  · {group.rows.length} {group.rows.length === 1 ? "rule" : "rules"}
                </span>
              </div>
              <For each={group.rows}>
                {(row) => (
                  <div class="grid min-h-14 grid-cols-[minmax(0,1fr)_150px_120px_84px] items-center gap-4 border-t border-zinc-100 px-3">
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span class="text-sm">{row.whatItCovers}</span>
                      <span class="truncate font-mono text-xs text-zinc-500">
                        {row.rule.subjectPattern}
                      </span>
                    </span>
                    <span class="text-xs text-zinc-700">{row.scope}</span>
                    <span class="text-xs text-zinc-500">{row.givenOn}</span>
                    <button
                      type="button"
                      class="h-8 rounded-lg border border-zinc-200 bg-white text-xs hover:bg-zinc-50 disabled:opacity-50"
                      disabled={props.change.changeState()._tag === "Saving"}
                      onClick={() => props.change.revokeRule(row.rule.id)}
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </For>
            </section>
          )}
        </For>
      </Show>
    </section>
  )
}

function LimitsAtEveryLevel() {
  return (
    <section aria-labelledby="limits-heading" class="flex flex-col gap-2">
      <h2 id="limits-heading" class="text-xl font-semibold">
        Always true, at every level
      </h2>
      <div class="grid grid-cols-2 gap-2">
        <For each={LIMITS_AT_EVERY_LEVEL}>
          {(limit) => (
            <div class="flex gap-2 py-2 text-sm leading-5">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5 shrink-0 text-zinc-500"
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-width="1.5"
              >
                <path d="M8 22H16C18.83 22 20.24 22 21.12 21.12C22 20.24 22 18.83 22 16C22 13.17 22 11.76 21.12 10.88C20.24 10 18.83 10 16 10H8C5.17 10 3.76 10 2.88 10.88C2 11.76 2 13.17 2 16C2 18.83 2 20.24 2.88 21.12C3.76 22 5.17 22 8 22Z" />
                <path d="M12 14V18" opacity=".5" />
                <path d="M6 10V8C6 4.69 8.69 2 12 2C15.31 2 18 4.69 18 8V10" opacity=".5" />
              </svg>
              <span>{limit}</span>
            </div>
          )}
        </For>
      </div>
    </section>
  )
}

/** The Permissions page: one project at a time, its level, its rules, and the fixed limits. */
export function PermissionsPageOverview() {
  const allPermissions = createProjectPermissions()
  const chosen = createChosenPermissionsProject()
  const change = createPermissionSettingsChange()
  const shownPermissions = () =>
    allPermissions().find((permissions) => permissions.project.id === chosen.pickedProject()) ??
    allPermissions()[0]
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <div class="flex flex-wrap items-end gap-4">
        <div class="flex flex-col gap-2">
          <h1 class="text-3xl font-medium tracking-tight">What agents may do</h1>
          <p class="text-base text-zinc-600">
            Set once for each project. Agent OS enforces it in code, not the agent.
          </p>
        </div>
        <span class="grow" />
        <div role="tablist" aria-label="Project" class="flex gap-6 border-b border-line">
          <For each={allPermissions()} keyed={(permissions) => permissions.project.id}>
            {(permissions) => (
              <button
                type="button"
                role="tab"
                aria-selected={
                  shownPermissions()?.project.id === permissions().project.id ? "true" : "false"
                }
                class={`-mb-px flex h-10 items-center gap-2 border-b-2 text-sm ${
                  shownPermissions()?.project.id === permissions().project.id
                    ? "border-zinc-900 font-medium text-zinc-900"
                    : "border-transparent text-zinc-500"
                }`}
                onClick={() => chosen.pickProject(permissions().project.id)}
              >
                <ProjectIcon appearance={permissions().project.appearance} />
                {permissions().project.name}
              </button>
            )}
          </For>
        </div>
      </div>
      <Show
        when={shownPermissions()}
        fallback={<p class="text-sm text-zinc-500">Add a project to set what its agents may do.</p>}
      >
        {(permissions) => (
          <>
            <AutonomyLevelRadios permissions={permissions()} change={change} />
            <Show when={change.changeState()._tag === "SaveFailed"}>
              <span class="text-xs text-red-700" role="alert">
                The change was not saved. Try again.
              </span>
            </Show>
            <RulesYouGave permissions={permissions()} change={change} />
          </>
        )}
      </Show>
      <LimitsAtEveryLevel />
    </Loading>
  )
}
