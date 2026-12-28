import type { AppRunCommandState, AppRunStatus, ProjectCommand, ProjectId } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { createAppRunCommand, isAboutTheRunButtonOf } from "@/lib/app-run-command.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

export interface AppRunOfProject {
  readonly commandState: Accessor<AppRunCommandState | undefined>
  readonly status: Accessor<AppRunStatus | undefined>
  readonly isStarting: Accessor<boolean>
  /** Why the last start or stop did not work. */
  readonly problem: Accessor<string | undefined>
  /** Saves `command` as the user's yes and starts it. `false` when it did not start. */
  readonly start: (command: ProjectCommand) => Promise<boolean>
  readonly stop: () => void
}

/** Whether the app of a project runs. Events carry each new status. */
function createAppRunStatus(project: ProjectId): Accessor<AppRunStatus | undefined> {
  const daemon = useDaemonClient()
  const [status, setStatus] = createSignal<AppRunStatus>()
  let gotStatusFromAnEvent = false

  const show = (next: AppRunStatus) =>
    Effect.sync(() => {
      setStatus(() => next)
    })
  const watchChanges = daemon["daemon.watch"]().pipe(
    Stream.filter(isAboutTheRunButtonOf(project)),
    Stream.runForEach((event) => {
      if (event._tag !== "AppRunChanged") return Effect.void
      gotStatusFromAnEvent = true
      return show(event.status)
    }),
  )
  const askFirstStatus = daemon["project.appRunStatus"]({ project }).pipe(
    Effect.flatMap((first) => (gotStatusFromAnEvent ? Effect.void : show(first))),
    Effect.ignore,
  )

  onSettled(() => {
    const watching = Effect.runFork(watchChanges)
    const asking = Effect.runFork(askFirstStatus)
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
      Effect.runFork(Fiber.interrupt(asking))
    }
  })

  return status
}

/** The Run button of one project: its command, whether the app runs, and start and stop. */
export function createAppRunOfProject(project: ProjectId): AppRunOfProject {
  const daemon = useDaemonClient()
  const commandState = createAppRunCommand(project)
  const status = createAppRunStatus(project)
  const [isStarting, setIsStarting] = createSignal(false)
  const [problem, setProblem] = createSignal<string>()
  /** A signal shows a new value only after the next flush, and two presses can come before it. */
  let isStartAsked = false

  const askAndSayWhyNot = (request: Effect.Effect<unknown, unknown>) => {
    setProblem(undefined)
    return askDaemon(
      Effect.match(request, {
        onSuccess: () => true,
        onFailure: (error) => {
          setProblem(daemonErrorMessage(error))
          return false
        },
      }),
    )
  }

  return {
    commandState,
    status,
    isStarting,
    problem,
    start: async (command) => {
      if (isStartAsked) return false
      isStartAsked = true
      setIsStarting(true)
      const didStart = await askAndSayWhyNot(daemon["project.startAppRun"]({ project, command }))
      isStartAsked = false
      setIsStarting(false)
      return didStart
    },
    stop: () => void askAndSayWhyNot(daemon["project.stopAppRun"]({ project })),
  }
}
