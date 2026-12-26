import { AGENT_PRESETS, type AgentName } from "@agent-os/domain"
import {
  Config,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home, searchPathWithDockerDesktop } from "../../device/index.ts"
import { AdapterInstallFailed, AgentAdapters, NoAdapterToInstall } from "../AgentAdapters.ts"

export interface AgentAdaptersBunOptions {
  /** The program that acts as Bun: this process (`bun`, or the `agent-os` binary). */
  readonly bunProgram?: string
  /** Time limit for one install. Default: 5 minutes. */
  readonly installTimeout?: Duration.Input
  /** What `bun add` gets for an npm package. Default: the package name (from the npm registry). */
  readonly packageSpecOf?: (npmPackage: string) => string
}

const PackageBin = Schema.Struct({
  bin: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
  ),
})

/** A path in single quotes for `sh`. */
const quotedForShell = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

/**
 * The start script of one adapter. `BUN_BE_BUN=1` makes the `agent-os` binary act as Bun
 * (and plain `bun` ignores it); the preload removes it again, so programs that the adapter
 * starts (such as a Bun-built `claude`) do not see it.
 */
export const adapterStartScript = (options: {
  bunProgram: string
  forgetBunBeBunScript: string
  adapterScript: string
  npmPackage: string
}) =>
  [
    "#!/bin/sh",
    `# Made by Agent OS: starts ${options.npmPackage} with the Bun inside Agent OS.`,
    `BUN_BE_BUN=1 exec ${quotedForShell(options.bunProgram)} --preload ${quotedForShell(options.forgetBunBeBunScript)} ${quotedForShell(options.adapterScript)} "$@"`,
    "",
  ].join("\n")

const FORGET_BUN_BE_BUN = "delete process.env.BUN_BE_BUN\n"

/**
 * `AgentAdapters` with `bun add` into `<home>/tools`. Every write is inside the home folder
 * and passes `DeviceGuard.allowWrite` first.
 */
export const makeAgentAdaptersBun = (options: AgentAdaptersBunOptions = {}) =>
  Layer.effect(
    AgentAdapters,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const guard = yield* DeviceGuard
      const home = yield* Home
      const processPath = yield* Config.String("PATH").pipe(Effect.orElseSucceed(() => ""))
      // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for this process's own program
      const bunProgram = options.bunProgram ?? process.execPath
      const installTimeout = options.installTimeout ?? Duration.minutes(5)
      const packageSpecOf = options.packageSpecOf ?? ((npmPackage: string) => npmPackage)
      const toolsFolder = path.join(home.root, "tools")
      const commandFolder = path.join(toolsFolder, "bin")
      const forgetBunBeBunScript = path.join(toolsFolder, "forget-bun-be-bun.js")
      const commandSearchPath = `${commandFolder}:${searchPathWithDockerDesktop(processPath, home.userHome)}`
      const oneInstallAtATime = yield* Semaphore.make(1)

      const presetWithPackage = (name: AgentName) => {
        const preset = AGENT_PRESETS[name]
        return preset?.npmPackage !== undefined && preset.launch._tag === "Acp"
          ? Option.some({ npmPackage: preset.npmPackage, command: preset.launch.command })
          : Option.none()
      }

      const installFailed = (npmPackage: string) => (reason: string) =>
        new AdapterInstallFailed({ npmPackage, reason })

      const prepareToolsFolder = (npmPackage: string) =>
        Effect.gen(function* () {
          yield* guard.allowWrite(commandFolder)
          // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite above
          yield* fs.makeDirectory(commandFolder, { recursive: true, mode: 0o700 })
          const packageFile = path.join(toolsFolder, "package.json")
          if (!(yield* fs.exists(packageFile))) {
            // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite above
            yield* fs.writeFileString(packageFile, `{ "private": true }\n`)
          }
          // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite above
          yield* fs.writeFileString(forgetBunBeBunScript, FORGET_BUN_BE_BUN)
        }).pipe(Effect.mapError((e) => installFailed(npmPackage)(e.message)))

      const runBunAdd = (npmPackage: string) =>
        Effect.gen(function* () {
          const proc = yield* spawner.spawn(
            ChildProcess.make(
              bunProgram,
              ["add", "--cwd", toolsFolder, packageSpecOf(npmPackage)],
              {
                stdin: "ignore",
                env: { BUN_BE_BUN: "1" },
                extendEnv: true,
              },
            ),
          )
          const [output, code] = yield* Effect.all(
            [
              Stream.mkString(Stream.decodeText(Stream.merge(proc.stdout, proc.stderr))),
              proc.exitCode,
            ],
            { concurrency: "unbounded" },
          )
          if (code !== 0) {
            const lastLines = output.trim().split(/\r?\n/).slice(-5).join("\n")
            return yield* installFailed(npmPackage)(`bun add exited with ${code}: ${lastLines}`)
          }
        }).pipe(
          Effect.scoped,
          Effect.mapError((e) =>
            e instanceof AdapterInstallFailed ? e : installFailed(npmPackage)(e.message),
          ),
          Effect.timeoutOrElse({
            duration: installTimeout,
            orElse: () =>
              Effect.fail(
                installFailed(npmPackage)(
                  `no end after ${Duration.format(Duration.fromInputUnsafe(installTimeout))}`,
                ),
              ),
          }),
        )

      const adapterScriptOf = (npmPackage: string, command: string) =>
        Effect.gen(function* () {
          const packageFolder = path.join(toolsFolder, "node_modules", npmPackage)
          const manifest = yield* fs.readFileString(path.join(packageFolder, "package.json"))
          const { bin } = yield* Schema.decodeEffect(Schema.fromJsonString(PackageBin))(manifest)
          const relativeScript = typeof bin === "string" ? bin : bin?.[command]
          if (relativeScript === undefined) {
            return yield* installFailed(npmPackage)(`the package has no ${command} program`)
          }
          return path.join(packageFolder, relativeScript)
        }).pipe(
          Effect.mapError((e) =>
            e instanceof AdapterInstallFailed ? e : installFailed(npmPackage)(e.message),
          ),
        )

      const writeStartScript = (npmPackage: string, command: string, adapterScript: string) =>
        Effect.gen(function* () {
          const startScript = path.join(commandFolder, command)
          yield* guard.allowWrite(startScript)
          // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite above
          yield* fs.writeFileString(
            startScript,
            adapterStartScript({ bunProgram, forgetBunBeBunScript, adapterScript, npmPackage }),
            { mode: 0o700 },
          )
        }).pipe(Effect.mapError((e) => installFailed(npmPackage)(e.message)))

      const commandIsFound = (command: string) =>
        Effect.sync(
          () =>
            // biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup
            Bun.which(command, { PATH: commandSearchPath }) !== null,
        )

      return AgentAdapters.of({
        commandSearchPath,
        needsInstall: (name) =>
          Option.match(presetWithPackage(name), {
            onNone: () => Effect.succeed(false),
            onSome: ({ command }) => Effect.map(commandIsFound(command), (found) => !found),
          }),
        install: (name) =>
          Effect.gen(function* () {
            const preset = presetWithPackage(name)
            if (Option.isNone(preset)) return yield* new NoAdapterToInstall({ agent: name })
            const { npmPackage, command } = preset.value
            yield* prepareToolsFolder(npmPackage)
            yield* runBunAdd(npmPackage)
            const adapterScript = yield* adapterScriptOf(npmPackage, command)
            yield* writeStartScript(npmPackage, command, adapterScript)
            yield* Effect.logInfo(`installed ${npmPackage} in ${toolsFolder}`)
          }).pipe(
            Semaphore.withPermits(oneInstallAtATime, 1),
            Effect.withSpan("AgentAdapters.install", { attributes: { name } }),
          ),
      })
    }),
  )

/** `AgentAdapters` with this process as Bun. */
export const AgentAdaptersBun = makeAgentAdaptersBun()
