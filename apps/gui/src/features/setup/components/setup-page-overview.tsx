import type { DesktopAlertsChoice } from "@agent-os/domain"
import type { ToolCheck } from "@agent-os/protocol"
import type { JSX } from "@solidjs/web"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { AdapterInstallDialog } from "@/components/adapter-install-dialog.tsx"
import { presetsNotAdded } from "@/lib/agent-presets.ts"
import { createSetupOverview, type SetupOverview } from "../api/setup-overview.ts"
import { createForgeChoice, type ForgeKind } from "../stores/forge-choice.ts"
import {
  createSetupChange,
  type SetupChange,
  type SetupChangeState,
} from "../stores/setup-change.ts"
import { type SetupStepState, setupStepStates } from "../utils/setup-steps.ts"

const MAIN_BUTTON =
  "inline-flex h-8 items-center rounded-lg bg-zinc-900 px-3 text-sm font-medium whitespace-nowrap text-white disabled:opacity-40"
const OUTLINE_BUTTON =
  "inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-sm font-medium whitespace-nowrap hover:bg-zinc-50 disabled:opacity-40"
const TEXT_INPUT =
  "h-12 rounded-2xl border border-zinc-200 px-4 text-base outline-none focus:border-zinc-400"

function StepMark(props: { number: number; state: SetupStepState }) {
  return (
    <Switch>
      <Match when={props.state === "Done"}>
        <span role="img" aria-label="Done" class="flex size-6 items-center justify-center">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" class="text-running">
            <path
              fill="currentColor"
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12ZM16.0303 8.96967C16.3232 9.26256 16.3232 9.73744 16.0303 10.0303L11.0303 15.0303C10.7374 15.3232 10.2626 15.3232 9.96967 15.0303L7.96967 13.0303C7.67678 12.7374 7.67678 12.2626 7.96967 11.9697C8.26256 11.6768 8.73744 11.6768 9.03033 11.9697L10.5 13.4393L14.9697 8.96967C15.2626 8.67678 15.7374 8.67678 16.0303 8.96967Z"
            />
          </svg>
        </span>
      </Match>
      <Match when={props.state === "DoNow"}>
        <span class="flex size-6 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white">
          {props.number}
        </span>
      </Match>
      <Match when={props.state === "WaitsForEarlierStep"}>
        <span class="flex size-6 items-center justify-center rounded-full border border-zinc-300 text-xs text-zinc-500">
          {props.number}
        </span>
      </Match>
    </Switch>
  )
}

function SetupStep(props: {
  number: number
  state: SetupStepState
  title: string
  detail: JSX.Element
  children?: JSX.Element
}) {
  return (
    <li class="grid grid-cols-[24px_minmax(0,1fr)] gap-4 border-t border-zinc-100 py-4">
      <StepMark number={props.number} state={props.state} />
      <div class="flex min-w-0 flex-col gap-4">
        <div class="flex flex-col">
          <span
            class={`text-base font-medium ${props.state === "WaitsForEarlierStep" ? "text-zinc-500" : ""}`}
          >
            {props.title}
          </span>
          <span class="text-sm text-zinc-500">{props.detail}</span>
        </div>
        <Show when={props.state === "DoNow"}>{props.children}</Show>
      </div>
    </li>
  )
}

const missingRequiredTools = (tools: ReadonlyArray<ToolCheck>) =>
  tools.filter((tool) => tool.required && tool.path === undefined)

const toolsInWords = (tools: ReadonlyArray<ToolCheck>): string => {
  const missing = missingRequiredTools(tools)
  if (missing.length > 0) return `Not found: ${missing.map((tool) => tool.name).join(", ")}.`
  const found = tools
    .filter((tool) => tool.path !== undefined)
    .map((tool) => [tool.name, tool.version].filter(Boolean).join(" "))
  return `${found.join(", ")} found.`
}

const FORGE_KIND_CHOICES: ReadonlyArray<{ kind: ForgeKind; title: string; detail: string }> = [
  {
    kind: "Managed",
    title: "Managed Gitea",
    detail: "Agent OS runs Gitea in Docker on this computer. Recommended.",
  },
  {
    kind: "External",
    title: "My own Gitea",
    detail: "Give its address and a token. The token goes to the system keychain.",
  },
]

const forgeButtonLabel = (kind: ForgeKind, saving: boolean) => {
  if (kind === "Managed") return saving ? "Starting" : "Start the forge"
  return saving ? "Connecting" : "Connect"
}

function ForgeStepForm(props: { change: SetupChange }) {
  const choice = createForgeChoice()
  const saving = () => props.change.changeState()._tag === "Saving"
  return (
    <div class="flex flex-col gap-4">
      <fieldset class="flex flex-col">
        <legend class="sr-only">Forge</legend>
        <For each={FORGE_KIND_CHOICES}>
          {(option) => (
            <label class="flex cursor-pointer items-start gap-3 py-3">
              <input
                type="radio"
                name="setup-forge-kind"
                class="mt-0.5 size-4 accent-zinc-900"
                checked={choice.kind() === option.kind}
                onChange={() => choice.pickKind(option.kind)}
              />
              <span class="flex flex-col">
                <span class="text-sm font-medium">{option.title}</span>
                <span class="text-xs text-zinc-500">{option.detail}</span>
              </span>
            </label>
          )}
        </For>
      </fieldset>
      <Show when={choice.kind() === "External"}>
        <div class="flex flex-col gap-3">
          <input
            aria-label="Gitea address"
            placeholder="https://gitea.example.com"
            class={TEXT_INPUT}
            value={choice.address()}
            onInput={(event) => choice.setAddress(event.currentTarget.value)}
          />
          <Show when={choice.addressIsInvalid()}>
            <span class="text-xs text-red-700" role="alert">
              Write the address as https://host or https://host/path, with no slash at the end.
            </span>
          </Show>
          <input
            aria-label="Gitea token"
            type="password"
            autocomplete="off"
            placeholder="Access token"
            class={TEXT_INPUT}
            value={choice.token()}
            onInput={(event) => choice.setToken(event.currentTarget.value)}
          />
        </div>
      </Show>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class={MAIN_BUTTON}
          disabled={saving() || choice.target() === undefined}
          onClick={() => {
            const target = choice.target()
            if (target !== undefined) props.change.connectForge(target)
          }}
        >
          {forgeButtonLabel(choice.kind(), saving())}
        </button>
        <Show when={choice.kind() === "Managed"}>
          <span class="text-xs text-zinc-500">Takes about a minute the first time.</span>
        </Show>
      </div>
    </div>
  )
}

const DESKTOP_ALERTS_IN_WORDS: Record<DesktopAlertsChoice, string> = {
  notChosen: "Only when work is blocked and needs you. You choose.",
  on: "On: only when work is blocked and needs you.",
  off: "Off. Turn them on in Settings at any time.",
}

function SetupSteps(props: { overview: SetupOverview; change: SetupChange }) {
  const states = () =>
    setupStepStates({
      homeFolder: true,
      tools: missingRequiredTools(props.overview.tools).length === 0,
      forge: props.overview.forge !== undefined,
      codingAgent: props.overview.agents.length > 0,
      desktopAlerts: props.overview.desktopAlerts !== "notChosen",
    })
  const saving = () => props.change.changeState()._tag === "Saving"
  return (
    <ol class="flex flex-col">
      <SetupStep
        number={1}
        state={states().homeFolder}
        title="Home folder"
        detail={
          <>
            <span class="font-mono text-xs">{props.overview.daemon.home}</span> is ready.
          </>
        }
      />
      <SetupStep
        number={2}
        state={states().tools}
        title="Tools"
        detail={toolsInWords(props.overview.tools)}
      >
        <p class="text-sm text-zinc-600">Install the missing tools, then reload this page.</p>
      </SetupStep>
      <SetupStep
        number={3}
        state={states().forge}
        title="Forge"
        detail={
          props.overview.forge === undefined
            ? "Task branches and pull requests live here, not in your repo."
            : `${props.overview.forge.connection.url} · ${props.overview.forge.connection.user}`
        }
      >
        <ForgeStepForm change={props.change} />
      </SetupStep>
      <SetupStep
        number={4}
        state={states().codingAgent}
        title="Coding agent"
        detail={
          props.overview.agents.length === 0
            ? "Claude, Codex, or any agent that speaks ACP."
            : props.overview.agents.map((agent) => agent.name).join(", ")
        }
      >
        <div class="flex gap-2">
          <For each={presetsNotAdded(props.overview.agents)}>
            {(name) => (
              <button
                type="button"
                class={OUTLINE_BUTTON}
                disabled={saving()}
                onClick={() => props.change.addPresetAgent(name)}
              >
                Add {name}
              </button>
            )}
          </For>
        </div>
      </SetupStep>
      <SetupStep
        number={5}
        state={states().desktopAlerts}
        title="Desktop alerts"
        detail={DESKTOP_ALERTS_IN_WORDS[props.overview.desktopAlerts]}
      >
        <div class="flex gap-2">
          <button
            type="button"
            class={MAIN_BUTTON}
            disabled={saving()}
            onClick={() => props.change.chooseDesktopAlerts("on")}
          >
            Turn on
          </button>
          <button
            type="button"
            class={OUTLINE_BUTTON}
            disabled={saving()}
            onClick={() => props.change.chooseDesktopAlerts("off")}
          >
            No alerts
          </button>
        </div>
      </SetupStep>
    </ol>
  )
}

const reasonOfFailedStep = (state: SetupChangeState) =>
  state._tag === "SaveFailed" ? state.reason : undefined

/** The Setup page: home folder, tools, forge, coding agent and desktop alerts, in order. */
export function SetupPageOverview() {
  const change = createSetupChange()
  const overview = createSetupOverview(change.savedChangeCount)
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <Show when={reasonOfFailedStep(change.changeState())}>
        {(reason) => (
          <span class="text-sm text-red-700" role="alert">
            Not saved: {reason()}
          </span>
        )}
      </Show>
      <AdapterInstallDialog adapterInstall={change.adapterInstall} />
      <SetupSteps overview={overview()} change={change} />
      <div class="flex items-center gap-2 border-t border-zinc-100 pt-2">
        <span class="text-sm text-zinc-500">
          Then add your first project with + in the sidebar.
        </span>
        <span class="grow" />
        <a href="/" class="h-8 px-2 text-sm leading-8 text-zinc-600 hover:text-zinc-900">
          Do the rest later
        </a>
      </div>
    </Loading>
  )
}
