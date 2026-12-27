import {
  type Agent,
  agentDisplayName,
  DaemonLogKeptForMinutes,
  type ForgeStatus,
  MergeMode,
  type ProjectId,
} from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import { AdapterInstallDialog } from "@/components/adapter-install-dialog.tsx"
import { AgentIcon } from "@/components/icons/agent-icon.tsx"
import { DEFAULT_PROJECT_APPEARANCE, ProjectIcon } from "@/components/icons/project-icon.tsx"
import { PageSectionsLoading } from "@/components/page-sections-loading.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { createAgentModelOffer } from "@/lib/agent-model-offer.ts"
import { presetsNotAdded } from "@/lib/agent-presets.ts"
import { effortLimitOfValue, effortLimitValue } from "@/lib/effort-limit-choices.ts"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { NumberStepper } from "@/ui/number-stepper.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import { Select } from "@/ui/select.tsx"
import { Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createDelayedPendingLook } from "@/ui/spin-delay.ts"
import { StatusDot } from "@/ui/status-dot.tsx"
import { Switch } from "@/ui/switch.tsx"
import { createSettingsOverview, type SettingsOverview } from "../api/settings-overview.ts"
import { type Confirmation, createConfirmation } from "../stores/confirmation.ts"
import { createDeviceSettingsEditing } from "../stores/device-settings-editing.ts"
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
import {
  effortLimitItems,
  modelChoiceItems,
  modelChoiceOfValue,
  modelChoiceValue,
} from "../utils/model-choice-words.ts"
import { durationInWords, startedAgo } from "../utils/settings-words.ts"

function SettingsSection(props: { title: string; description?: string; children: JSX.Element }) {
  return (
    <section aria-label={props.title} class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <SectionHeading>{props.title}</SectionHeading>
        <Show when={props.description}>
          <p class="text-sm text-zinc-600">{props.description}</p>
        </Show>
      </div>
      <div class="flex flex-col">{props.children}</div>
    </section>
  )
}

/** One setting: its name, what it is for, its value, and the controls that change it. */
function SettingRow(props: {
  name: string
  icon?: JSX.Element
  description?: string
  value?: JSX.Element
  children?: JSX.Element
}) {
  return (
    <div class="flex min-h-14 flex-wrap items-center gap-4 border-t border-zinc-100 py-2">
      <div class="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
        <span class="flex items-center gap-2 text-sm font-medium">
          {props.icon}
          {props.name}
        </span>
        <Show when={props.description}>
          <span class="text-sm text-zinc-500">{props.description}</span>
        </Show>
      </div>
      <Show when={props.value}>
        <span class="flex min-w-0 items-center gap-3 text-sm text-zinc-600">{props.value}</span>
      </Show>
      {props.children}
    </div>
  )
}

/**
 * An action that asks once more before it runs: the second press shows `askAgain`. `danger` (red)
 * for what removes something, `outline` for a stop that the user can undo.
 */
function ConfirmedButton(props: {
  confirmation: Confirmation
  confirmationKey: string
  label: string
  askAgain: string
  onConfirmed: () => void
  change: SettingsChange
  variant: "danger" | "outline"
  icon?: SolarIconName
}) {
  return (
    <Button
      variant={props.variant}
      busy={props.change.changeState()._tag === "Saving"}
      onClick={() => props.confirmation.press(props.confirmationKey, props.onConfirmed)}
    >
      <Show when={props.icon}>{(icon) => <SolarIcon name={icon()} size={16} />}</Show>
      {props.confirmation.waitingForSecondPress() === props.confirmationKey
        ? props.askAgain
        : props.label}
    </Button>
  )
}

const LOG_KEPT_FOR_CHOICES = DaemonLogKeptForMinutes.literals.map((minutes) => ({
  value: String(minutes),
  label: durationInWords(minutes),
}))

function ThisComputer(props: { overview: SettingsOverview; change: SettingsChange }) {
  const editing = createDeviceSettingsEditing(() => props.overview.settings, props.change)
  const keepLogsFor = (value: string) => {
    const minutes = DaemonLogKeptForMinutes.literals.find((choice) => String(choice) === value)
    if (minutes !== undefined) editing.saveSetting("log.keptForMinutes", minutes)
  }
  return (
    <SettingsSection title="This computer">
      <SettingRow name="Name" value={props.overview.daemon.deviceName} />
      <SettingRow
        name="Agent OS"
        value={
          <>
            <span class="inline-flex items-center gap-2">
              <StatusDot tone="green" />
              Running
            </span>
            <span>Version {props.overview.daemon.version}</span>
            <span>{startedAgo(props.overview.daemon.startedAt, new Date())}</span>
          </>
        }
      />
      <SettingRow
        name="Home folder"
        value={<span class="truncate font-mono text-xs">{props.overview.daemon.home}</span>}
      />
      <SettingRow
        name="Keep logs for"
        description="Logs show what Agent OS did and which errors it met. Older ones are deleted."
      >
        <Select
          label="Keep logs for"
          items={LOG_KEPT_FOR_CHOICES}
          value={String(editing.shownSettings["log.keptForMinutes"])}
          onValueChange={keepLogsFor}
        />
      </SettingRow>
    </SettingsSection>
  )
}

/** At the bottom of the page: what ends the work of every agent on this computer. */
function RestartAndStop(props: { change: SettingsChange; confirmation: Confirmation }) {
  return (
    <SettingsSection title="Restart and stop">
      <SettingRow
        name="Restart Agent OS"
        description="Try this if agents or the forge stop responding. Running agents stop and start again later."
      >
        <ConfirmedButton
          confirmation={props.confirmation}
          confirmationKey="restart-agent-os"
          label="Restart"
          askAgain="Restart now"
          onConfirmed={() => props.change.restartAgentOs()}
          change={props.change}
          variant="outline"
          icon="restart"
        />
      </SettingRow>
      <SettingRow
        name="Stop Agent OS"
        description="Every agent stops its work. To start Agent OS again, run “agent-os open” in a terminal."
      >
        <ConfirmedButton
          confirmation={props.confirmation}
          confirmationKey="stop-agent-os"
          label="Stop"
          askAgain="Stop now"
          onConfirmed={() => props.change.stopAgentOs()}
          change={props.change}
          variant="outline"
          icon="stop"
        />
      </SettingRow>
    </SettingsSection>
  )
}

/**
 * The model and highest effort of one agent. The choices come from the agent itself, which takes a
 * few seconds to start, so they load apart from the page.
 */
function AgentModelSettings(props: { agent: Agent; change: SettingsChange }) {
  const offerState = createAgentModelOffer(() => props.agent.name)
  const offer = () => {
    const state = offerState()
    return state._tag === "Offered" ? state.offer : undefined
  }
  const cannotAskReason = () => {
    const state = offerState()
    return state._tag === "CannotAsk" ? state.reason : undefined
  }
  const saveModelChoice = (value: string) =>
    props.change.saveModelSettings(props.agent.name, {
      ...props.agent.modelSettings,
      modelChoice: modelChoiceOfValue(value),
    })
  const saveEffortLimit = (value: string) =>
    props.change.saveModelSettings(props.agent.name, {
      ...props.agent.modelSettings,
      effortLimit: effortLimitOfValue(value),
    })
  return (
    <div class="pl-6">
      <Loading fallback={<Skeleton class="my-3 h-9 w-full" />}>
        <SettingRow
          name="Model"
          description={
            cannotAskReason() === undefined
              ? "Auto uses a stronger model for harder work, and a lighter one for small tasks."
              : `${agentDisplayName(props.agent.name)} did not list its models: ${cannotAskReason()}`
          }
        >
          <Select
            label={`Model of ${agentDisplayName(props.agent.name)}`}
            items={modelChoiceItems({
              agentName: agentDisplayName(props.agent.name),
              offer: offer(),
              saved: props.agent.modelSettings.modelChoice,
            })}
            value={modelChoiceValue(props.agent.modelSettings.modelChoice)}
            onValueChange={saveModelChoice}
          />
        </SettingRow>
        <SettingRow
          name="Highest reasoning effort"
          description="More effort costs more. Agent OS never goes above this level."
        >
          <Select
            label={`Highest reasoning effort of ${agentDisplayName(props.agent.name)}`}
            items={effortLimitItems({
              offer: offer(),
              saved: props.agent.modelSettings.effortLimit,
            })}
            value={effortLimitValue(props.agent.modelSettings.effortLimit)}
            onValueChange={saveEffortLimit}
          />
        </SettingRow>
      </Loading>
    </div>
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
      description="Agent OS starts these agents on this computer. You sign in to each agent in its own app."
    >
      <Show
        when={props.overview.agents.length > 0}
        fallback={<p class="border-t border-zinc-100 py-4 text-sm text-zinc-500">No agent yet.</p>}
      >
        <For each={props.overview.agents} keyed={(agent) => agent.name}>
          {(agent) => (
            <>
              <SettingRow
                name={agentDisplayName(agent().name)}
                icon={<AgentIcon agent={agent().name} />}
                value={
                  <Show when={agent().isDefault}>
                    <span>Default</span>
                  </Show>
                }
              >
                <ConfirmedButton
                  variant="danger"
                  confirmation={props.confirmation}
                  change={props.change}
                  confirmationKey={`agent:${agent().name}`}
                  label="Remove"
                  askAgain="Remove it?"
                  onConfirmed={() => props.change.removeAgent(agent().name)}
                />
              </SettingRow>
              <AgentModelSettings agent={agent()} change={props.change} />
            </>
          )}
        </For>
      </Show>
      <div class="flex flex-wrap gap-2 pt-2">
        <For each={presetsNotAdded(props.overview.agents)}>
          {(name) => (
            <Button
              busy={props.change.changeState()._tag === "Saving"}
              onClick={() => props.change.addPresetAgent(name)}
            >
              <AgentIcon agent={name} />
              Add {agentDisplayName(name)}
            </Button>
          )}
        </For>
      </div>
    </SettingsSection>
  )
}

const forgeProblemInWords = (forge: ForgeStatus): string | undefined => {
  if (!forge.health.reachable) return forge.health.problem ?? "Not reachable"
  if (!forge.health.authenticated) return forge.health.problem ?? "The forge refuses the token"
  return undefined
}

function Forge(props: {
  overview: SettingsOverview
  change: SettingsChange
  confirmation: Confirmation
}) {
  return (
    <SettingsSection
      title="Forge"
      description="Agents push their branches and pull requests here. Your repository gets only what you merge."
    >
      <Show
        when={props.overview.forge}
        fallback={
          <SettingRow name="No forge">
            <ButtonLink href={SETUP_PATH}>Set up a forge</ButtonLink>
          </SettingRow>
        }
      >
        {(forge) => (
          <SettingRow
            name={forge().connection.mode === "managed" ? "Managed Gitea" : "Gitea"}
            value={
              <Show
                when={forgeProblemInWords(forge())}
                fallback={
                  <>
                    <span class="inline-flex items-center gap-2">
                      <StatusDot tone="green" />
                      {forge().connection.url}
                    </span>
                    <span>{forge().connection.user}</span>
                  </>
                }
              >
                {(problem) => (
                  <span class="inline-flex items-center gap-2">
                    <StatusDot tone="amber" />
                    {problem()}
                  </span>
                )}
              </Show>
            }
          >
            <ButtonLink href={forge().connection.url} opensNewTab variant="quiet">
              Open
            </ButtonLink>
            <ConfirmedButton
              variant="danger"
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
  const editing = createDeviceSettingsEditing(() => props.overview.settings, props.change)
  const showsSaving = createDelayedPendingLook(() => props.change.changeState()._tag === "Saving")
  return (
    <SettingsSection title="Running tasks">
      <SettingRow name="Agents at once" description="On this computer, over all projects.">
        <NumberStepper
          label="Agents at once"
          value={editing.shownSettings["execution.parallel"]}
          min={1}
          disabled={showsSaving()}
          onValueCommit={(count) => editing.saveSetting("execution.parallel", count)}
        />
      </SettingRow>
      <SettingRow
        name="Who merges"
        description="A project at Careful always waits for you to merge."
      >
        <SegmentedControl
          label="Who merges"
          items={MERGE_MODES}
          value={editing.shownSettings["review.merge"]}
          disabled={showsSaving()}
          onValueChange={(mode) => editing.saveSetting("review.merge", mode)}
        />
      </SettingRow>
      <SettingRow name="Desktop alerts" description="Only when work is blocked and needs you.">
        <Switch
          label="Desktop alerts"
          checked={editing.shownSettings["alerts.desktop"] === "on"}
          disabled={showsSaving()}
          onCheckedChange={(isOn) => editing.saveSetting("alerts.desktop", isOn ? "on" : "off")}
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
      description="Forget removes a project from Agent OS. Its folder and the forge stay as they are."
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
              <ConfirmedButton
                variant="danger"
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
                      busy={props.change.changeState()._tag === "Saving"}
                      onClick={() => {
                        props.change.setProjectAppearance(project.id, draft().appearance)
                        props.lookEditing.stop()
                      }}
                    >
                      Save icon and color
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

/**
 * The Settings page: this computer, its agents, its forge, how tasks run, the projects, and at the
 * bottom restart and stop.
 */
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
      <ThisComputer overview={overview()} change={change} />
      <CodingAgents overview={overview()} change={change} confirmation={confirmation} />
      <Forge overview={overview()} change={change} confirmation={confirmation} />
      <RunningTasks overview={overview()} change={change} />
      <Projects
        overview={overview()}
        change={change}
        confirmation={confirmation}
        lookEditing={lookEditing}
      />
      <RestartAndStop change={change} confirmation={confirmation} />
    </Loading>
  )
}
