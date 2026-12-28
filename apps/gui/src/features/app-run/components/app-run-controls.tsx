import type { AppRunCommandState, AppRunStatus, ProjectId } from "@agent-os/domain"
import { createEffect, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink, IconButton } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { type AppRunOfProject, createAppRunOfProject } from "../stores/app-run.ts"
import { createRunDialogs, type RunDialogs } from "../stores/run-dialogs.ts"
import { failureOfRun } from "../utils/run-failure.ts"
import { AppOutputDialog } from "./app-output-dialog.tsx"
import { ConfirmRunDialog } from "./confirm-run-dialog.tsx"

const runningOf = (status: AppRunStatus | undefined) =>
  status?._tag === "Running" ? status : undefined

const lastEndOf = (status: AppRunStatus | undefined) =>
  status?._tag === "NotRunning" ? status.lastEnd : undefined

const stateWithCommandOf = (state: AppRunCommandState | undefined) =>
  state === undefined || state._tag === "NoAppRunCommandFound" ? undefined : state

const foundCommandOf = (state: AppRunCommandState | undefined) =>
  state?._tag === "WaitingForUserToConfirm" ? state.found : undefined

function ShowOutputButton(props: { dialogs: RunDialogs; hasFailed: boolean }) {
  return (
    <span class="relative inline-flex">
      <IconButton label="Show output" onClick={() => props.dialogs.open("Output")}>
        <SolarIcon name="terminal" size={18} />
      </IconButton>
      <Show when={props.hasFailed}>
        <span class="pointer-events-none absolute top-1 right-1 flex">
          <StatusDot tone="red" label="The app failed" />
        </span>
      </Show>
    </span>
  )
}

function RunningControls(props: {
  run: AppRunOfProject
  dialogs: RunDialogs
  address: string | undefined
}) {
  return (
    <>
      <Show when={props.address}>
        {(address) => (
          <ButtonLink variant="outline" href={address()} opensNewTab>
            Open
          </ButtonLink>
        )}
      </Show>
      <ShowOutputButton dialogs={props.dialogs} hasFailed={false} />
      <Button onClick={() => props.run.stop()}>
        <SolarIcon name="stop" size={16} />
        Stop
      </Button>
    </>
  )
}

function StartControls(props: { run: AppRunOfProject; dialogs: RunDialogs }) {
  const press = () => {
    const state = stateWithCommandOf(props.run.commandState())
    if (state?._tag === "Confirmed") void props.run.start(state.command)
    else props.dialogs.open("ConfirmRun")
  }
  return (
    <Show when={stateWithCommandOf(props.run.commandState())}>
      <Show when={failureOfRun(lastEndOf(props.run.status()))}>
        <ShowOutputButton dialogs={props.dialogs} hasFailed />
      </Show>
      <Button busy={props.run.isStarting()} onClick={press}>
        <SolarIcon name="play" size={16} />
        Run
      </Button>
    </Show>
  )
}

/**
 * The Run button of a project's page and what goes with it: Open, the output and Stop. It shows
 * nothing until a command is known, and it never is the page's main action.
 */
export function AppRunControls(props: { project: ProjectId }) {
  const run = createAppRunOfProject(props.project)
  const dialogs = createRunDialogs()
  const runFromDialog = async (command: Parameters<AppRunOfProject["start"]>[0]) => {
    if (await run.start(command)) dialogs.close()
  }
  /** The command can be saved in another tab: then this dialog has nothing to ask. */
  createEffect(
    () => foundCommandOf(run.commandState()) === undefined,
    (hasNothingToConfirm) => {
      if (hasNothingToConfirm && dialogs.openDialog() === "ConfirmRun") dialogs.close()
    },
  )
  return (
    <Show when={run.status()}>
      <Show when={run.problem()}>
        {(problem) => (
          <Show when={dialogs.openDialog() !== "ConfirmRun"}>
            <AlertText>{problem()}</AlertText>
          </Show>
        )}
      </Show>
      <Show when={runningOf(run.status())} fallback={<StartControls run={run} dialogs={dialogs} />}>
        {(running) => <RunningControls run={run} dialogs={dialogs} address={running().address} />}
      </Show>
      <Show when={foundCommandOf(run.commandState())}>
        {(found) => (
          <ConfirmRunDialog
            open={dialogs.openDialog() === "ConfirmRun"}
            onClose={() => dialogs.close()}
            found={found()}
            isStarting={run.isStarting()}
            problem={run.problem()}
            onRun={(command) => void runFromDialog(command)}
          />
        )}
      </Show>
      <AppOutputDialog
        project={props.project}
        end={lastEndOf(run.status())}
        open={dialogs.openDialog() === "Output"}
        onClose={() => dialogs.close()}
      />
    </Show>
  )
}
