import { lastLinesOfOutput, MAX_OUTPUT_BYTES, type ProjectCommand } from "@agent-os/domain"
import { Duration, Effect, Fiber, Option, Ref, Stream } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"

/** Why a command did not succeed, and the end of what it printed. */
export interface CommandFailure {
  readonly problem: string
  readonly lastLines: string
}

/** A command that ignores the polite signal is killed after this time. */
const TIME_TO_STOP = Duration.seconds(3)

/** A process that the command left behind can hold the output open after the command ended. */
const TIME_FOR_THE_LAST_OUTPUT = Duration.seconds(1)

/** Test runners and package managers do not watch files or ask questions when this is set. */
const NOBODY_IS_AT_THE_TERMINAL = { CI: "true" }

/**
 * Runs one command of the project in a work tree, in the shell, to its end. A failure is a value:
 * `None` when the command succeeded. The command and every process that it started are gone when
 * this ends, also after the time limit or an interrupt. The command gets no access to the forge:
 * the code that it runs is the agent's.
 */
export const runProjectCommand = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  {
    command,
    folder,
    timeLimit,
  }: {
    readonly command: ProjectCommand
    readonly folder: string
    readonly timeLimit: Duration.Duration
  },
): Effect.Effect<Option.Option<CommandFailure>> =>
  Effect.gen(function* () {
    const endOfOutput = yield* Ref.make("")
    const failedBecause = (problem: string) =>
      Effect.map(Ref.get(endOfOutput), (output) =>
        Option.some({ problem, lastLines: lastLinesOfOutput(output) }),
      )

    const waitForExitCode = Effect.gen(function* () {
      const running = yield* spawner.spawn(
        ChildProcess.make(command, {
          shell: true,
          cwd: folder,
          stdin: "ignore",
          env: NOBODY_IS_AT_THE_TERMINAL,
          extendEnv: true,
          forceKillAfter: TIME_TO_STOP,
        }),
      )
      const keepingEndOfOutput = yield* Effect.forkScoped(
        Stream.runForEach(Stream.decodeText(running.all), (text) =>
          Ref.update(endOfOutput, (output) => (output + text).slice(-MAX_OUTPUT_BYTES)),
        ),
      )
      const exitCode = Number(yield* running.exitCode)
      yield* Effect.ignore(Effect.timeout(Fiber.join(keepingEndOfOutput), TIME_FOR_THE_LAST_OUTPUT))
      return exitCode
    }).pipe(Effect.scoped)

    return yield* waitForExitCode.pipe(
      Effect.timeoutOption(timeLimit),
      Effect.flatMap(
        Option.match({
          onNone: () =>
            failedBecause(`\`${command}\` did not end in ${Duration.format(timeLimit)}`),
          onSome: (exitCode) =>
            exitCode === 0
              ? Effect.succeedNone
              : failedBecause(`\`${command}\` ended with code ${exitCode}`),
        }),
      ),
      Effect.catch((error) => failedBecause(`\`${command}\` did not run: ${error.message}`)),
    )
  })
