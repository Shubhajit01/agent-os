import { Effect, Stream } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"

export interface SetupCommand {
  readonly file: string
  readonly args: ReadonlyArray<string>
  /** Where to look for `file`. Default: the PATH of this process. */
  readonly searchPath?: string
}

export interface SetupCommandResult {
  readonly succeeded: boolean
  /** The last line of its error output, or why it did not start. */
  readonly problem: string
}

const lastLineOf = (output: string) => output.trim().split(/\r?\n/).at(-1) ?? ""

/** Runs one command of the setup to its end. It never fails: a problem is in the result. */
export const runSetupCommand = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  { file, args, searchPath }: SetupCommand,
): Effect.Effect<SetupCommandResult> =>
  Effect.gen(function* () {
    const running = yield* spawner.spawn(
      ChildProcess.make(file, args, {
        stdin: "ignore",
        stdout: "ignore",
        ...(searchPath === undefined ? {} : { env: { PATH: searchPath }, extendEnv: true }),
      }),
    )
    const [errorOutput, exitCode] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(running.stderr)), running.exitCode],
      { concurrency: "unbounded" },
    )
    return {
      succeeded: Number(exitCode) === 0,
      problem: lastLineOf(errorOutput) || `${file} ended with code ${exitCode}`,
    }
  }).pipe(
    Effect.scoped,
    Effect.catch((error) =>
      Effect.succeed({ succeeded: false, problem: `could not run ${file}: ${error.message}` }),
    ),
  )
