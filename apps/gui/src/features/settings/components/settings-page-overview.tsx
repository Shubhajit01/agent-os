import { type ForgeStatus, MergeMode } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { createSettingsOverview, type SettingsOverview } from "../api/settings-overview.ts"
import { type Confirmation, createConfirmation } from "../stores/confirmation.ts"
import {
  createSettingsChange,
  type SettingsChange,
  type SettingsChangeState,
} from "../stores/settings-change.ts"
import { agentDetail, presetsNotAdded, startedAgo } from "../utils/settings-words.ts"

const QUIET_BUTTON = "h-8 rounded-lg px-2 text-sm whitespace-nowrap text-zinc-600 hover:bg-zinc-50"
const DANGER_BUTTON = "h-8 rounded-lg px-2 text-sm whitespace-nowrap text-red-700 hover:bg-red-50"
const OUTLINE_BUTTON =
  "inline-flex h-8 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium whitespace-nowrap hover:bg-zinc-50 disabled:opacity-50"

function SettingsSection(props: { title: string; note: string; children: JSX.Element }) {
  return (
    <section aria-label={props.title} class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <h2 class="text-xl font-semibold">{props.title}</h2>
        <p class="text-sm text-zinc-600">{props.note}</p>
      </div>
      <div class="flex flex-col">{props.children}</div>
    </section>
  )
}

function SettingRow(props: { name: string; detail: JSX.Element; children?: JSX.Element }) {
  return (
    <div class="flex min-h-14 flex-wrap items-center gap-4 border-t border-zinc-100 py-2">
      <div class="flex min-w-0 flex-[1_1_240px] flex-col">
        <span class="text-sm font-medium">{props.name}</span>
        <span class="text-xs text-zinc-500">{props.detail}</span>
      </div>
      {props.children}
    </div>
  )
}

/** A red action that asks once more before it runs. */
function ConfirmedDangerButton(props: {
  confirmation: Confirmation
  confirmationKey: string
  label: string
  askAgain: string
  onConfirmed: () => void
  change: SettingsChange
}) {
  return (
    <button
      type="button"
      class={`${DANGER_BUTTON} disabled:opacity-40`}
      disabled={props.change.changeState()._tag === "Saving"}
      onClick={() => props.confirmation.press(props.confirmationKey, props.onConfirmed)}
    >
      {props.confirmation.waitingForSecondPress() === props.confirmationKey
        ? props.askAgain
        : props.label}
    </button>
  )
}

function ThisComputer(props: { overview: SettingsOverview }) {
  return (
    <SettingsSection
      title="This computer"
      note="The daemon runs here and keeps everything on this disk."
    >
      <SettingRow name={props.overview.daemon.deviceName} detail="Device name from the system" />
      <SettingRow
        name="Daemon"
        detail={
          <span class="inline-flex items-center gap-2">
            <span aria-hidden="true" class="size-2 rounded-full bg-green-500" />
            Running · v{props.overview.daemon.version} ·{" "}
            {startedAgo(props.overview.daemon.startedAt, new Date())}
          </span>
        }
      />
      <SettingRow
        name="Home folder"
        detail={<span class="font-mono">{props.overview.daemon.home}</span>}
      />
    </SettingsSection>
  )
}

function CodingAgents(props: {
  overview: SettingsOverview
  change: SettingsChange
  confirmation: Confirmation
}) {
  return (
    <SettingsSection
      title="Coding agents"
      note="Agent OS starts these through ACP. Your login stays with the agent."
    >
      <Show
        when={props.overview.agents.length > 0}
        fallback={<p class="border-t border-zinc-100 py-4 text-sm text-zinc-500">No agent yet.</p>}
      >
        <For each={props.overview.agents}>
          {(agent) => (
            <SettingRow name={agent.name} detail={agentDetail(agent)}>
              <ConfirmedDangerButton
                confirmation={props.confirmation}
                change={props.change}
                confirmationKey={`agent:${agent.name}`}
                label="Remove"
                askAgain="Remove it?"
                onConfirmed={() => props.change.removeAgent(agent.name)}
              />
            </SettingRow>
          )}
        </For>
      </Show>
      <div class="flex flex-wrap gap-2 pt-2">
        <For each={presetsNotAdded(props.overview.agents)}>
          {(name) => (
            <button
              type="button"
              class={OUTLINE_BUTTON}
              disabled={props.change.changeState()._tag === "Saving"}
              onClick={() => props.change.addPresetAgent(name)}
            >
              <span aria-hidden="true">+</span>
              Add {name}
            </button>
          )}
        </For>
      </div>
    </SettingsSection>
  )
}

const forgeHealthInWords = (forge: ForgeStatus): string => {
  if (!forge.health.reachable) return forge.health.problem ?? "Not reachable"
  if (!forge.health.authenticated) return forge.health.problem ?? "The forge refuses the token"
  return `${forge.connection.url} · ${forge.connection.user}`
}

function Forge(props: {
  overview: SettingsOverview
  change: SettingsChange
  confirmation: Confirmation
}) {
  return (
    <SettingsSection
      title="Forge"
      note="Where task branches and pull requests live. Your repo gets only what you merge."
    >
      <Show
        when={props.overview.forge}
        fallback={<SettingRow name="No forge" detail="Connect one with agent-os forge setup." />}
      >
        {(forge) => (
          <SettingRow
            name={forge().connection.mode === "managed" ? "Managed Gitea" : "Gitea"}
            detail={
              <span class="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  class={`size-2 rounded-full ${forge().health.reachable && forge().health.authenticated ? "bg-green-500" : "bg-amber-500"}`}
                />
                {forgeHealthInWords(forge())}
              </span>
            }
          >
            <a href={forge().connection.url} target="_blank" rel="noreferrer" class={QUIET_BUTTON}>
              <span class="inline-flex h-8 items-center">Open</span>
            </a>
            <ConfirmedDangerButton
              confirmation={props.confirmation}
              change={props.change}
              confirmationKey="forge"
              label="Disconnect"
              askAgain="Disconnect it?"
              onConfirmed={() => props.change.disconnectForge()}
            />
          </SettingRow>
        )}
      </Show>
    </SettingsSection>
  )
}

const MERGE_MODE_LABEL: Record<MergeMode, string> = {
  auto: "Agent OS, when checks pass",
  manual: "You, in the forge",
}

function RunningTasks(props: { overview: SettingsOverview; change: SettingsChange }) {
  const agentsAtOnce = () => props.overview.settings["execution.parallel"]
  const saving = () => props.change.changeState()._tag === "Saving"
  return (
    <SettingsSection title="Running tasks" note="How much work runs at once, and who merges.">
      <SettingRow name="Agents at once" detail="On this computer, over all projects">
        <div class="inline-flex h-8 items-center rounded-lg border border-zinc-200">
          <button
            type="button"
            aria-label="Fewer"
            class="size-8 disabled:opacity-40"
            disabled={saving() || agentsAtOnce() <= 1}
            onClick={() => props.change.setAgentsAtOnce(agentsAtOnce() - 1)}
          >
            −
          </button>
          <span class="min-w-6 text-center text-sm tabular-nums">{agentsAtOnce()}</span>
          <button
            type="button"
            aria-label="More"
            class="size-8 disabled:opacity-40"
            disabled={saving()}
            onClick={() => props.change.setAgentsAtOnce(agentsAtOnce() + 1)}
          >
            +
          </button>
        </div>
      </SettingRow>
      <SettingRow
        name="Who merges"
        detail="A project at Careful always waits for you (Permissions)"
      >
        <div role="radiogroup" aria-label="Who merges" class="inline-flex gap-1">
          <For each={MergeMode.literals}>
            {(mode) => (
              <label
                class={`flex h-8 cursor-pointer items-center rounded-lg px-3 text-sm ${
                  props.overview.settings["review.merge"] === mode
                    ? "bg-zinc-900 font-medium text-white"
                    : "border border-zinc-200 text-zinc-700"
                }`}
              >
                <input
                  type="radio"
                  name="who-merges"
                  class="sr-only"
                  checked={props.overview.settings["review.merge"] === mode}
                  disabled={saving()}
                  onChange={() => props.change.setMergeMode(mode)}
                />
                {MERGE_MODE_LABEL[mode]}
              </label>
            )}
          </For>
        </div>
      </SettingRow>
    </SettingsSection>
  )
}

function Projects(props: {
  overview: SettingsOverview
  change: SettingsChange
  confirmation: Confirmation
}) {
  return (
    <SettingsSection
      title="Projects"
      note="Forget removes the project from Agent OS. Your repo and the forge stay as they are."
    >
      <For each={props.overview.projects}>
        {(project) => (
          <div class="flex min-h-14 items-center gap-3 border-t border-zinc-100">
            <ProjectIcon appearance={project.appearance} />
            <span class="text-sm font-medium">{project.name}</span>
            <span class="truncate font-mono text-xs text-zinc-500">{project.path}</span>
            <Show when={project.status === "missing"}>
              <span class="text-xs text-amber-700">Folder missing</span>
            </Show>
            <span class="grow" />
            <ConfirmedDangerButton
              confirmation={props.confirmation}
              change={props.change}
              confirmationKey={`project:${project.id}`}
              label="Forget"
              askAgain="Forget it?"
              onConfirmed={() => props.change.forgetProject(project.id)}
            />
          </div>
        )}
      </For>
    </SettingsSection>
  )
}

const reasonOfFailedSave = (state: SettingsChangeState) =>
  state._tag === "SaveFailed" ? state.reason : undefined

/** The Settings page: this computer, its agents, its forge, how tasks run, and the projects. */
export function SettingsPageOverview() {
  const change = createSettingsChange()
  const confirmation = createConfirmation()
  const overview = createSettingsOverview(change.savedChangeCount)
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <Show when={reasonOfFailedSave(change.changeState())}>
        {(reason) => (
          <span class="text-xs text-red-700" role="alert">
            The change was not saved: {reason()}
          </span>
        )}
      </Show>
      <ThisComputer overview={overview()} />
      <CodingAgents overview={overview()} change={change} confirmation={confirmation} />
      <Forge overview={overview()} change={change} confirmation={confirmation} />
      <RunningTasks overview={overview()} change={change} />
      <Projects overview={overview()} change={change} confirmation={confirmation} />
    </Loading>
  )
}
