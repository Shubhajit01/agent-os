import { Duration, Effect, Layer, Option } from "effect"
import { type ToolInfo, ToolProbe } from "./ToolProbe.ts"

export interface ToolProbeOptions {
  /** Search path. Default: the PATH of this process. */
  readonly path?: string
  /** Time limit for `<tool> --version`. Default: 2 seconds. */
  readonly versionTimeout?: Duration.Input
}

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

const runVersion = (path: string, timeout: Duration.Input): Effect.Effect<string | undefined> =>
  Effect.tryPromise(async (signal) => {
    const proc = Bun.spawn([path, "--version"], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      signal,
    })
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    if (code !== 0) return undefined
    return parseVersion(stdout) ?? parseVersion(stderr)
  }).pipe(
    Effect.timeoutOption(timeout),
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  )

/** Makes a ToolProbe. `find` never fails: a missing tool or version is `undefined`. */
export const makeToolProbe = (options: ToolProbeOptions = {}) => {
  const timeout = options.versionTimeout ?? Duration.seconds(2)
  return ToolProbe.of({
    find: (name) =>
      Effect.gen(function* () {
        const path =
          name.length === 0
            ? null
            : Bun.which(name, options.path === undefined ? {} : { PATH: options.path })
        if (path === null) return { name, path: undefined, version: undefined } satisfies ToolInfo
        const version = yield* runVersion(path, timeout)
        return { name, path, version } satisfies ToolInfo
      }).pipe(Effect.withSpan("ToolProbe.find", { attributes: { name } })),
  })
}

/** ToolProbe on the PATH of this process: `Bun.which`, then `<tool> --version`. */
export const ToolProbeLive: Layer.Layer<ToolProbe> = Layer.sync(ToolProbe, () => makeToolProbe())
