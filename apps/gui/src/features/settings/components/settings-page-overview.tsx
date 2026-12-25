import { type ForgeStatus, MergeMode, type ProjectId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { AdapterInstallDialog } from "@/components/adapter-install-dialog.tsx"
import { DEFAULT_PROJECT_APPEARANCE, ProjectIcon } from "@/components/icons/project-icon.tsx"
import { PageSectionsLoading } from "@/components/page-sections-loading.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { presetsNotAdded } from "@/lib/agent-presets.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { NumberStepper } from "@/ui/number-stepper.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { Switch } from "@/ui/switch.tsx"
import { createSettingsOverview, type SettingsOverview } from "../api/settings-overview.ts"
import { type Confirmation, createConfirmation } from "../stores/confirmation.ts"
import {
  createProjectLookEditing,
  type ProjectLookDraft,
  type ProjectLookEditing,
} from "../stores/project-look-editing.ts"
import {
  createSettingsChange,
  type SettingsChange,
  type SettingsChangeState,
} from "../stores/settings-change.ts"
import { agentDetail, startedAgo } from "../utils/settings-words.ts"

function SettingsSection(props: { title: string; note: string; children: JSX.Element }) {
  return (
    <section aria-label={props.title} class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <SectionHeading>{props.title}</SectionHeading>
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
    <Button
      variant="danger"
      disabled={props.change.changeState()._tag === "Saving"}
      onClick={() => props.confirmation.press(props.confirmationKey, props.onConfirmed)}
    >
      {props.confirmation.waitingForSecondPress() === props.confirmationKey
        ? props.askAgain
        : props.label}
    </Button>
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
            <StatusDot tone="green" />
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
            <Button
              disabled={props.change.changeState()._tag === "Saving"}
              onClick={() => props.change.addPresetAgent(name)}
            >
              <span aria-hidden="true">+</span>
              Add {name}
            </Button>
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
        fallback={
          <SettingRow name="No forge" detail="Agents need one to open pull requests.">
            <ButtonLink href="/setup">Set up a forge</ButtonLink>
          </SettingRow>
        }
      >
        {(forge) => (
          <SettingRow
            name={forge().connection.mode === "managed" ? "Managed Gitea" : "Gitea"}
            detail={
              <span class="inline-flex items-center gap-2">
                <StatusDot
                  tone={
                    forge().health.reachable && forge().health.authenticated ? "green" : "amber"
                  }
                />
                {forgeHealthInWords(forge())}
              </span>
            }
          >
            <ButtonLink href={forge().connection.url} opensNewTab variant="quiet">
              Open
            </ButtonLink>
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

const MERGE_MODES = MergeMode.literals.map((mode) => ({
  value: mode,
  label: MERGE_MODE_LABEL[mode],
}))

function RunningTasks(props: { overview: SettingsOverview; change: SettingsChange }) {
  const agentsAtOnce = () => props.overview.settings["execution.parallel"]
  const saving = () => props.change.changeState()._tag === "Saving"
  return (
    <SettingsSection
      title="Running tasks"
      note="How much work runs at once, who merges, and when Agent OS alerts you."
    >
      <SettingRow name="Agents at once" detail="On this computer, over all projects">
        <NumberStepper
          label="Agents at once"
          value={agentsAtOnce()}
          min={1}
          disabled={saving()}
          onValueCommit={(count) => props.change.setAgentsAtOnce(count)}
        />
      </SettingRow>
      <SettingRow
        name="Who merges"
        detail="A project at Careful always waits for you (Permissions)"
      >
        <SegmentedControl
          label="Who merges"
          items={MERGE_MODES}
          value={props.overview.settings["review.merge"]}
          disabled={saving()}
          onValueChange={(mode) => props.change.setMergeMode(mode)}
        />
      </SettingRow>
      <SettingRow name="Desktop alerts" detail="Only when work is blocked and needs you">
        <Switch
          label="Desktop alerts"
          checked={props.overview.settings["alerts.desktop"] === "on"}
          disabled={saving()}
          onCheckedChange={(isOn) => props.change.setDesktopAlerts(isOn ? "on" : "off")}
        />
      </SettingRow>
    </SettingsSection>
  )
}

const draftOf = (draft: ProjectLookDraft | undefined, project: ProjectId) =>
  draft?.project === project ? draft : undefined

function Projects(props: {
  overview: SettingsOverview
  change: SettingsChange
  confirmation: Confirmation
  lookEditing: ProjectLookEditing
}) {
  return (
    <SettingsSection
      title="Projects"
      note="Forget removes the project from Agent OS. Your repo and the forge stay as they are."
    >
      <For each={props.overview.projects}>
        {(project) => (
          <>
            <div class="flex min-h-14 items-center gap-3 border-t border-zinc-100">
              <ProjectIcon appearance={project.appearance} />
              <span class="text-sm font-medium">{project.name}</span>
              <span class="truncate font-mono text-xs text-zinc-500">{project.path}</span>
              <Show when={project.status === "missing"}>
                <span class="text-xs text-amber-700">Folder missing</span>
              </Show>
              <span class="grow" />
              <Button
                variant="quiet"
                aria-expanded={props.lookEditing.draft()?.project === project.id ? "true" : "false"}
                onClick={() =>
                  props.lookEditing.start(
                    project.id,
                    project.appearance ?? DEFAULT_PROJECT_APPEARANCE,
                  )
                }
              >
                Icon and color
              </Button>
              <ConfirmedDangerButton
                confirmation={props.confirmation}
                change={props.change}
                confirmationKey={`project:${project.id}`}
                label="Forget"
                askAgain="Forget it?"
                onConfirmed={() => props.change.forgetProject(project.id)}
              />
            </div>
            <Show when={draftOf(props.lookEditing.draft(), project.id)}>
              {(draft) => (
                <div class="flex flex-col gap-6 pb-6 pl-7">
                  <ProjectLookPicker
                    appearance={draft().appearance}
                    onChange={(appearance) => props.lookEditing.pick(appearance)}
                  />
                  <div class="flex gap-2">
                    <Button
                      disabled={props.change.changeState()._tag === "Saving"}
                      onClick={() => {
                        props.change.setProjectAppearance(project.id, draft().appearance)
                        props.lookEditing.stop()
                      }}
                    >
                      Save look
                    </Button>
                    <Button variant="quiet" onClick={() => props.lookEditing.stop()}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </Show>
          </>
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
  const lookEditing = createProjectLookEditing()
  const overview = createSettingsOverview(change.savedChangeCount)
  return (
    <Loading fallback={<PageSectionsLoading label="Loading settings" sectionCount={4} />}>
      <Show when={reasonOfFailedSave(change.changeState())}>
        {(reason) => <AlertText>The change was not saved: {reason()}</AlertText>}
      </Show>
      <AdapterInstallDialog adapterInstall={change.adapterInstall} />
      <ThisComputer overview={overview()} />
      <CodingAgents overview={overview()} change={change} confirmation={confirmation} />
      <Forge overview={overview()} change={change} confirmation={confirmation} />
      <RunningTasks overview={overview()} change={change} />
      <Projects
        overview={overview()}
        change={change}
        confirmation={confirmation}
        lookEditing={lookEditing}
      />
    </Loading>
  )
}
