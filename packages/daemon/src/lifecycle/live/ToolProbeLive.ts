import { Duration, Effect, Layer, Option, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { AgentAdapters } from "../../agent/index.ts"
import { type ToolInfo, ToolProbe } from "../ToolProbe.ts"

export interface ToolProbeOptions {
  /** Search path. Default: the PATH of this process. */
  readonly path?: string
  /** Time limit for `<tool> --version`. Default: 2 seconds. */
  readonly versionTimeout?: Duration.Input
  /** Default: on macOS, the `git` of Apple (`APPLE_GIT`). */
  readonly appleGit?: AppleGit
}

/**
 * macOS has a `git` file from the start, but it works only when Apple's command line tools are
 * installed. Without them each run of it opens Apple's installer window, so `find` asks
 * `xcode-select -p` before it runs that file.
 */
export interface AppleGit {
  readonly path: string
  readonly xcodeSelect: string
}
const APPLE_GIT: AppleGit = { path: "/usr/bin/git", xcodeSelect: "/usr/bin/xcode-select" }

const appleGitOfThisSystem = (): AppleGit | undefined =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin" ? APPLE_GIT : undefined

const VERSION = /\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?/

/** Gets the version from `--version` output: the first version number, or else the first line. */
export const parseVersion = (output: string): string | undefined => {
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (line === undefined) return undefined
  return line.match(VERSION)?.[0] ?? line
}

const appleCommandLineToolsAreInstalled = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  xcodeSelect: string,
): Effect.Effect<boolean> =>
  spawner
    .exitCode(
      ChildProcess.make(xcodeSelect, ["-p"], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      }),
    )
    .pipe(
      Effect.map((exitCode) => Number(exitCode) === 0),
      Effect.orElseSucceed(() => false),
    )

/** Runs `<path> --version` through Effect's `ChildProcessSpawner`. The scope stops it on timeout. */
const runVersion = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  path: string,
  timeout: Duration.Input,
): Effect.Effect<string | undefined> =>
  Effect.gen(function* () {
    const proc = yield* spawner.spawn(ChildProcess.make(path, ["--version"], { stdin: "ignore" }))
    const [stdout, stderr, code] = yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(proc.stdout)),
        Stream.mkString(Stream.decodeText(proc.stderr)),
        proc.exitCode,
      ],
      { concurrency: "unbounded" },
    )
    if (code !== 0) return undefined
    return parseVersion(stdout) ?? parseVersion(stderr)
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(timeout),
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  )

/**
 * Makes a ToolProbe. `find` never fails: a missing tool or version is `undefined`.
 * Effect has no PATH lookup, so `find` uses `Bun.which`; the version runs through Effect.
 */
export const makeToolProbe = (options: ToolProbeOptions = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const timeout = options.versionTimeout ?? Duration.seconds(2)
    const appleGit = options.appleGit ?? appleGitOfThisSystem()
    const isAppleGitWithoutItsTools = (path: string) =>
      appleGit === undefined || path !== appleGit.path
        ? Effect.succeed(false)
        : Effect.map(
            appleCommandLineToolsAreInstalled(spawner, appleGit.xcodeSelect),
            (areInstalled) => !areInstalled,
          )
    return ToolProbe.of({
      find: (name) =>
        Effect.gen(function* () {
          const path =
            name.length === 0
              ? null
              : // biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup
                Bun.which(name, options.path === undefined ? {} : { PATH: options.path })
          if (path === null || (yield* isAppleGitWithoutItsTools(path)))
            return { name, path: undefined, version: undefined } satisfies ToolInfo
          const version = yield* runVersion(spawner, path, timeout)
          return { name, path, version } satisfies ToolInfo
        }).pipe(Effect.withSpan("ToolProbe.find", { attributes: { name } })),
    })
  })

/**
 * ToolProbe on `AgentAdapters.commandSearchPath`: the adapters that Agent OS installed, the PATH
 * of this process, then the folders of Docker Desktop. `Bun.which`, then `<tool> --version`.
 */
export const ToolProbeLive: Layer.Layer<
  ToolProbe,
  never,
  ChildProcessSpawner.ChildProcessSpawner | AgentAdapters
> = Layer.effect(
  ToolProbe,
  Effect.flatMap(AgentAdapters, ({ commandSearchPath }) =>
    makeToolProbe({ path: commandSearchPath }),
  ),
)
