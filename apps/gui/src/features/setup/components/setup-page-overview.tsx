import { agentDisplayName, type ComputerSetup, type SetupAgent } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { type Accessor, For, Loading, Match, Show, Switch } from "solid-js"
import { PageSectionsLoading } from "@/components/page-sections-loading.tsx"
import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { useComputerSetup } from "@/lib/computer-setup.ts"
import { dockerNameOn, systemOfThisComputer } from "@/lib/computer-system.ts"
import { HOME_PATH } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { Checkbox } from "@/ui/checkbox.tsx"
import { Label } from "@/ui/label.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import { Switch as OnOffSwitch } from "@/ui/switch.tsx"
import { createDesktopAlertsSwitch, type DesktopAlertsSwitch } from "../api/desktop-alerts.ts"
import { type AgentChoice, createAgentChoice } from "../stores/agent-choice.ts"
import { createForgeChoice, type ForgeChoice } from "../stores/forge-choice.ts"
import { createSetupInstall, type SetupInstall } from "../stores/setup-install.ts"
import {
  choicesToInstall,
  dockerIsNeeded,
  forgeQuestionOf,
  installButtonLabel,
  phaseOfSetup,
  type SetupPhase,
  stateOfPart,
} from "../utils/setup-choices.ts"
import { NOT_NEEDED } from "../utils/setup-lines.ts"
import { helpForForge, helpForTool, type ToolWithHelp } from "../utils/tool-help.ts"
import { ForgeKindChoice, OwnGiteaFields } from "./forge-choice-form.tsx"
import { SetupLineRow } from "./setup-line-row.tsx"
import { ToolHelpBox } from "./tool-help-box.tsx"

const THIS_SYSTEM = systemOfThisComputer()
const DOCKER_NAME = dockerNameOn(THIS_SYSTEM)

const HEADING: Record<SetupPhase, { readonly title: string; readonly lead?: string }> = {
  Choosing: {
    title: "Set up this computer",
    lead: "Agent OS installs what is missing and starts it.",
  },
  Installing: {
    title: "Setting up this computer",
    lead: "You can close this window. The install goes on.",
  },
  Finished: { title: "This computer is ready" },
}

function ToolRow(props: {
  tool: ToolWithHelp
  title: string
  description: string
  setup: ComputerSetup
  isNeeded: boolean
}) {
  return (
    <Show when={stateOfPart(props.setup, props.tool)}>
      {(state) => (
        <SetupLineRow
          title={props.title}
          description={props.description}
          state={state()}
          status={props.isNeeded ? undefined : NOT_NEEDED}
        >
          <Show when={props.isNeeded && helpForTool(props.tool, state(), THIS_SYSTEM)}>
            {(help) => <ToolHelpBox help={help()} />}
          </Show>
        </SetupLineRow>
      )}
    </Show>
  )
}

function ForgeRow(props: { setup: ComputerSetup; choice: ForgeChoice }) {
  const question = () => forgeQuestionOf(props.setup)
  return (
    <Show when={stateOfPart(props.setup, "forge")}>
      {(state) => (
        <SetupLineRow
          title="Forge"
          description="Agents push their branches and pull requests here. Your repository gets only what you merge."
          state={state()}
        >
          <Show when={helpForForge(state())}>{(help) => <ToolHelpBox help={help()} />}</Show>
          <Show when={question() === "WhichForge"}>
            <ForgeKindChoice choice={props.choice} />
          </Show>
          <Show
            when={
              question() === "NewToken" ||
              (question() === "WhichForge" && props.choice.kind() === "External")
            }
          >
            <OwnGiteaFields choice={props.choice} />
          </Show>
        </SetupLineRow>
      )}
    </Show>
  )
}

function AgentRow(props: {
  agent: SetupAgent
  phase: SetupPhase
  choice: AgentChoice
  install: SetupInstall
}) {
  const id = () => `setup-agent-${props.agent.name}`
  const canBeChosen = () =>
    props.phase === "Choosing" &&
    (props.agent.state._tag === "Missing" || props.agent.state._tag === "Failed")
  const isChosen = () => props.choice.isChosen(props.agent.name)
  return (
    <SetupLineRow
      title={agentDisplayName(props.agent.name)}
      state={props.agent.state}
      status={
        props.agent.state._tag === "Missing" && !isChosen()
          ? { mark: "ToDo", words: "" }
          : undefined
      }
      checkboxId={canBeChosen() ? id() : undefined}
      checkbox={
        <Checkbox
          id={id()}
          checked={isChosen()}
          onCheckedChange={(chosen) => props.choice.choose(props.agent.name, chosen)}
        />
      }
      action={
        <Show when={props.phase === "Finished" && props.agent.state._tag === "Failed"}>
          <div>
            <Button onClick={() => props.install.installAgentAgain(props.agent.name)}>
              Try again
            </Button>
          </div>
        </Show>
      }
    />
  )
}

function DesktopAlertsRow(props: { alerts: DesktopAlertsSwitch }) {
  return (
    <li class="flex items-center justify-between gap-4 border-t border-zinc-100 py-4 pl-9">
      <div class="flex flex-col gap-0.5">
        <Label for="setup-desktop-alerts" size="large">
          Desktop alerts
        </Label>
        <span class="text-sm text-zinc-600">Only when work is blocked and needs you.</span>
      </div>
      <OnOffSwitch
        id="setup-desktop-alerts"
        label="Desktop alerts"
        checked={props.alerts.isOn()}
        onCheckedChange={(isOn) => props.alerts.turn(isOn)}
      />
    </li>
  )
}

function SetupActions(props: {
  setup: ComputerSetup
  phase: SetupPhase
  forge: ForgeTarget | undefined
  agents: AgentChoice
  alerts: DesktopAlertsSwitch
  install: SetupInstall
}) {
  const addProjectDialog = useAddProjectDialogOpening()
  const choices = () =>
    choicesToInstall(props.setup, { forge: props.forge, agents: props.agents.chosenAgents() })
  const isAsking = () => props.install.requestState()._tag === "Asking"
  return (
    <div class="sticky bottom-0 flex items-center justify-end gap-2 border-t border-zinc-100 bg-white py-4">
      <Switch>
        <Match when={props.phase === "Choosing"}>
          <ButtonLink href={HOME_PATH} variant="quiet" size="large">
            Do the rest later
          </ButtonLink>
          <Show when={installButtonLabel(props.setup, DOCKER_NAME)}>
            {(label) => (
              <Button
                variant="primary"
                size="large"
                disabled={choices() === undefined}
                busy={isAsking()}
                onClick={() => {
                  const chosen = choices()
                  if (chosen !== undefined) props.install.install(chosen, props.alerts.isOn())
                }}
              >
                {label()}
              </Button>
            )}
          </Show>
        </Match>
        <Match when={props.phase === "Installing"}>
          <Button
            variant="quiet"
            size="large"
            busy={isAsking()}
            onClick={() => props.install.stop()}
          >
            Stop the install
          </Button>
          <ButtonLink href={HOME_PATH} size="large">
            Go to Home
          </ButtonLink>
        </Match>
        <Match when={props.phase === "Finished"}>
          <ButtonLink href={HOME_PATH} variant="quiet" size="large">
            Go to Home
          </ButtonLink>
          <Button variant="primary" size="large" onClick={() => addProjectDialog.show()}>
            Add a project
          </Button>
        </Match>
      </Switch>
    </div>
  )
}

function SetupWizard(props: { setup: ComputerSetup }) {
  const phase = () => phaseOfSetup(props.setup)
  const forge = createForgeChoice()
  const agents = createAgentChoice(() => props.setup)
  const alerts = createDesktopAlertsSwitch()
  const install = createSetupInstall()
  const forgeTarget = () =>
    forgeQuestionOf(props.setup) === "NewToken" ? forge.ownGitea() : forge.target()
  const shownAgents = () =>
    phase() === "Choosing"
      ? props.setup.agents
      : props.setup.agents.filter(({ state }) => state._tag !== "Missing")
  const refusal = () => {
    const state = install.requestState()
    return state._tag === "Refused" ? state.reason : undefined
  }
  return (
    <>
      <PageHeader title={HEADING[phase()].title} lead={HEADING[phase()].lead} />
      <ul class="flex flex-col">
        <ToolRow
          tool="git"
          title="Git"
          description="Keeps the history of your code."
          setup={props.setup}
          isNeeded
        />
        <ToolRow
          tool="docker"
          title={DOCKER_NAME}
          description="Runs the managed forge."
          setup={props.setup}
          isNeeded={dockerIsNeeded(props.setup, forgeTarget())}
        />
        <ForgeRow setup={props.setup} choice={forge} />
        <For each={shownAgents()} keyed={(agent) => agent.name}>
          {(agent: Accessor<SetupAgent>) => (
            <AgentRow agent={agent()} phase={phase()} choice={agents} install={install} />
          )}
        </For>
        <Show when={phase() === "Choosing"}>
          <DesktopAlertsRow alerts={alerts} />
        </Show>
      </ul>
      <Show when={refusal()}>{(reason) => <AlertText>Not started: {reason()}</AlertText>}</Show>
      <SetupActions
        setup={props.setup}
        phase={phase()}
        forge={forgeTarget()}
        agents={agents}
        alerts={alerts}
        install={install}
      />
    </>
  )
}

function CheckingThisComputer() {
  return (
    <>
      <PageHeader title={HEADING.Choosing.title} lead="Checking what is ready on this computer." />
      <PageSectionsLoading label="Checking this computer" sectionCount={2} />
    </>
  )
}

/** The Setup page: what is ready, what "Install" does, how the install goes, then the first project. */
export function SetupPageOverview() {
  const { setupNow } = useComputerSetup()
  return (
    <Loading fallback={<CheckingThisComputer />}>
      <Show when={setupNow()} fallback={<CheckingThisComputer />}>
        {(setup) => <SetupWizard setup={setup()} />}
      </Show>
    </Loading>
  )
}
