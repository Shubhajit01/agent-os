import type { DesktopAlert } from "@agent-os/domain"
import { type Duration, Effect, Layer } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DesktopAlertNotShown, DesktopNotifier } from "../DesktopNotifier.ts"

/**
 * The command for one alert on this system. The texts go as arguments of their own, never inside
 * a script, so a question with quotes cannot change the command.
 */
export const notificationCommandOfThisSystem = (
  alert: DesktopAlert,
): { readonly file: string; readonly args: ReadonlyArray<string> } =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin"
    ? {
        file: "osascript",
        args: [
          "-e",
          "on run argv",
          "-e",
          "display notification (item 2 of argv) with title (item 1 of argv)",
          "-e",
          "end run",
          alert.title,
          alert.body,
        ],
      }
    : { file: "notify-send", args: ["--app-name=Agent OS", "--", alert.title, alert.body] }

/** A notifier that hangs must not hold back the alerts after it. */
const NOTIFIER_TIME_LIMIT = "10 seconds"

export interface DesktopNotifierSystemCommandOptions {
  /** The command for an alert. Default: `notificationCommandOfThisSystem`. Tests give another. */
  readonly commandFor?: typeof notificationCommandOfThisSystem
  /** How long the command may run. Default: 10 seconds. */
  readonly timeLimit?: Duration.Input
}

/** Runs the system command and waits for it to end. Needs `ChildProcessSpawner`. */
export const makeDesktopNotifierSystemCommand = (
  options: DesktopNotifierSystemCommandOptions = {},
) =>
  Layer.effect(
    DesktopNotifier,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const commandFor = options.commandFor ?? notificationCommandOfThisSystem
      const timeLimit = options.timeLimit ?? NOTIFIER_TIME_LIMIT
      return DesktopNotifier.of({
        show: (alert) => {
          const { file, args } = commandFor(alert)
          return Effect.scoped(
            Effect.flatMap(
              spawner.spawn(
                ChildProcess.make(file, args, {
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                }),
              ),
              (notifier) => notifier.exitCode,
            ),
          ).pipe(
            Effect.mapError(
              (e) => new DesktopAlertNotShown({ reason: `could not run ${file}: ${e.message}` }),
            ),
            Effect.timeoutOrElse({
              duration: timeLimit,
              orElse: () =>
                Effect.fail(new DesktopAlertNotShown({ reason: `${file} did not end in time` })),
            }),
            Effect.flatMap((code) =>
              code === 0
                ? Effect.void
                : Effect.fail(new DesktopAlertNotShown({ reason: `${file} exited with ${code}` })),
            ),
          )
        },
      })
    }),
  )
