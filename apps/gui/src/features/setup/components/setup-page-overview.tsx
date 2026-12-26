import {
  agentDisplayName,
  type ComputerSetup,
  type SetupAgent,
  type SetupPartState,
} from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { type Accessor, For, Loading, Match, Show, Switch } from "solid-js"
import { PageBesideColorPanel } from "@/components/page-beside-color-panel.tsx"
import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { useComputerSetup } from "@/lib/computer-setup.ts"
import { dockerNameOn, systemOfThisComputer } from "@/lib/computer-system.ts"
import { HOME_PATH } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { Checkbox } from "@/ui/checkbox.tsx"
import { GuideCard } from "@/ui/guide-card.tsx"
import { Label } from "@/ui/label.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { StepCount } from "@/ui/step-count.tsx"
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
import { NOT_NEEDED, statusOfSetupLine, WILL_BE_CONNECTED } from "../utils/setup-lines.ts"
import { panelMessageOfSetup, WHAT_AGENTS_NEED } from "../utils/setup-panel-message.ts"
import { countSetupSteps, statusOfAgentsStep } from "../utils/setup-steps.ts"
import { helpForForge, helpForTool, type ToolWithHelp } from "../utils/tool-help.ts"
import { ForgeKindChoice, OwnGiteaFields } from "./forge-choice-form.tsx"
import { SetupMark, SetupStateDetails, SetupStatusWords, SetupStep } from "./setup-step.tsx"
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

const isRunningOrNeedsTheUser = (state: SetupPartState) =>
  state._tag === "InProgress" ||
  state._tag === "Failed" ||
  statusOfSetupLine(state).mark === "NeedsTheUser"

function ToolStep(props: {
  tool: ToolWithHelp
  title: string
  description: string
  setup: ComputerSetup
  isNeeded: boolean
}) {
  return (
    <Show when={stateOfPart(props.setup, props.tool)}>
      {(state) => (
        <SetupStep
          title={props.title}
          description={props.description}
          status={props.isNeeded ? statusOfSetupLine(state()) : NOT_NEEDED}
          look={props.isNeeded && isRunningOrNeedsTheUser(state()) ? "Open" : "Quiet"}
        >
          <SetupStateDetails title={props.title} state={state()} />
          <Show when={helpForTool(props.tool, state(), THIS_SYSTEM)}>
            {(help) => <ToolHelpBox help={help()} />}
          </Show>
        </SetupStep>
      )}
    </Show>
  )
}

function ForgeStep(props: { setup: ComputerSetup; choice: ForgeChoice }) {
  const question = () => forgeQuestionOf(props.setup)
  const connectsTheirOwn = () =>
    question() === "WhichForge" &&
    props.choice.kind() === "External" &&
    stateOfPart(props.setup, "forge")?._tag === "Missing"
  return (
    <Show when={stateOfPart(props.setup, "forge")}>
      {(state) => (
        <SetupStep
          title="Forge"
          description="Agents push their branches and pull requests here. Your repository gets only what you merge."
          status={connectsTheirOwn() ? WILL_BE_CONNECTED : statusOfSetupLine(state())}
          look={question() !== "Nothing" || isRunningOrNeedsTheUser(state()) ? "Open" : "Quiet"}
        >
          <SetupStateDetails title="Forge" state={state()} />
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
        </SetupStep>
      )}
    </Show>
  )
}

/** What one press does for an agent when another agent is ready already. */
const labelOfAgentButton = (state: SetupPartState): string | undefined => {
  if (state._tag === "Failed") return "Try again"
  return state._tag === "SignedOut" && state.canSignIn ? "Sign in" : undefined
}

function AgentLine(props: {
  agent: SetupAgent
  phase: SetupPhase
  choice: AgentChoice
  install: SetupInstall
}) {
  const id = () => `setup-agent-${props.agent.name}`
  const title = () => agentDisplayName(props.agent.name)
  const canBeChosen = () =>
    props.phase === "Choosing" &&
    (props.agent.state._tag === "Missing" ||
      props.agent.state._tag === "Failed" ||
      (props.agent.state._tag === "SignedOut" && props.agent.state.canSignIn))
  const isChosen = () => props.choice.isChosen(props.agent.name)
  const status = () =>
    props.agent.state._tag === "Missing" && !isChosen()
      ? { mark: "ToDo" as const, words: "" }
      : statusOfSetupLine(props.agent.state)
  return (
    <li class="flex flex-col gap-2">
      <div class="flex min-h-6 items-center gap-3">
        <Show
          when={canBeChosen()}
          fallback={
            <>
              <SetupMark mark={status().mark} title={title()} />
              <span class="font-medium">{title()}</span>
            </>
          }
        >
          <Checkbox
            id={id()}
            checked={isChosen()}
            onCheckedChange={(chosen) => props.choice.choose(props.agent.name, chosen)}
          />
          <Label for={id()}>{title()}</Label>
        </Show>
        <span class="grow" />
        <SetupStatusWords status={status()} />
      </div>
      <SetupStateDetails title={title()} state={props.agent.state} />
      <Show when={props.phase === "Finished" && labelOfAgentButton(props.agent.state)}>
        {(label) => (
          <div>
            <Button onClick={() => props.install.makeAgentReady(props.agent.name)}>
              {label()}
            </Button>
          </div>
        )}
      </Show>
    </li>
  )
}

function CodingAgentsStep(props: {
  setup: ComputerSetup
  phase: SetupPhase
  choice: AgentChoice
  install: SetupInstall
}) {
  const shownAgents = () =>
    props.phase === "Choosing"
      ? props.setup.agents
      : props.setup.agents.filter(({ state }) => state._tag !== "Missing")
  const everyShownAgentIsReady = () => shownAgents().every(({ state }) => state._tag === "Ready")
  return (
    <SetupStep
      title="Coding agents"
      description="They do the tasks. One is enough."
      status={statusOfAgentsStep(shownAgents())}
      look={everyShownAgentIsReady() ? "Quiet" : "Open"}
    >
      <ul class="flex flex-col gap-3">
        <For each={shownAgents()} keyed={(agent) => agent.name}>
          {(agent: Accessor<SetupAgent>) => (
            <AgentLine
              agent={agent()}
              phase={props.phase}
              choice={props.choice}
              install={props.install}
            />
          )}
        </For>
      </ul>
    </SetupStep>
  )
}

function DesktopAlertsRow(props: { alerts: DesktopAlertsSwitch }) {
  return (
    <div class="flex items-center justify-between gap-4 rounded-3xl bg-zinc-100/70 px-6 py-4">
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
    </div>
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
  const choicesOnThePage = () => ({ forge: props.forge, agents: props.agents.chosenAgents() })
  const choices = () => choicesToInstall(props.setup, choicesOnThePage())
  const isAsking = () => props.install.requestState()._tag === "Asking"
  return (
    <div class="sticky bottom-0 flex items-center justify-end gap-2 bg-white py-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-white before:to-transparent">
      <Switch>
        <Match when={props.phase === "Choosing"}>
          <ButtonLink href={HOME_PATH} variant="quiet" size="large">
            Do the rest later
          </ButtonLink>
          <Show when={installButtonLabel(props.setup, choicesOnThePage(), DOCKER_NAME)}>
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
  const steps = () => countSetupSteps(props.setup, forgeTarget())
  const refusal = () => {
    const state = install.requestState()
    return state._tag === "Refused" ? state.reason : undefined
  }
  return (
    <PageBesideColorPanel
      message={panelMessageOfSetup(props.setup, forgeTarget())}
      contentPlace="top"
    >
      <PageHeader title={HEADING[phase()].title} lead={HEADING[phase()].lead} />
      <GuideCard top={<StepCount ready={steps().ready} total={steps().total} />}>
        <ul class="flex flex-col gap-1">
          <ToolStep
            tool="git"
            title="Git"
            description="Keeps the history of your code."
            setup={props.setup}
            isNeeded
          />
          <ToolStep
            tool="docker"
            title={DOCKER_NAME}
            description="Runs the managed forge."
            setup={props.setup}
            isNeeded={dockerIsNeeded(props.setup, forgeTarget())}
          />
          <ForgeStep setup={props.setup} choice={forge} />
          <CodingAgentsStep setup={props.setup} phase={phase()} choice={agents} install={install} />
        </ul>
      </GuideCard>
      <Show when={phase() === "Choosing"}>
        <DesktopAlertsRow alerts={alerts} />
      </Show>
      <Show when={refusal()}>{(reason) => <AlertText>Not started: {reason()}</AlertText>}</Show>
      <SetupActions
        setup={props.setup}
        phase={phase()}
        forge={forgeTarget()}
        agents={agents}
        alerts={alerts}
        install={install}
      />
    </PageBesideColorPanel>
  )
}

function CheckingThisComputer() {
  return (
    <PageBesideColorPanel message={WHAT_AGENTS_NEED} contentPlace="top">
      <PageHeader title={HEADING.Choosing.title} lead="Checking what is ready on this computer." />
      <LoadingPlaceholder label="Checking this computer">
        <GuideCard top={<Skeleton class="h-5 w-24" />}>
          <div class="flex flex-col gap-3 px-4 pb-3">
            <Skeleton class="h-6 w-40" />
            <Skeleton class="h-6 w-56" />
            <Skeleton class="h-40" />
            <Skeleton class="h-32" />
          </div>
        </GuideCard>
      </LoadingPlaceholder>
    </PageBesideColorPanel>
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
