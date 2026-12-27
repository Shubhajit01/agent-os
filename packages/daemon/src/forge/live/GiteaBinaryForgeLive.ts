import {
  Config,
  type Duration,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  Random,
  Redacted,
  Ref,
  Schedule,
  Scope,
  Semaphore,
  Stream,
} from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home } from "../../device/index.ts"
import { LocalForgeError } from "../Errors.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { FORGE_DATA_FOLDER, LocalForge } from "../LocalForge.ts"

export const GITEA_VERSION = "1.26.4"
export const GITEA_USER = "agent-os"
export const TOKEN_SCOPES = ["write:repository", "write:user"] as const

interface GiteaAsset {
  readonly file: string
  readonly sha256: string
}

const GITEA_ASSETS: Record<string, GiteaAsset> = {
  "darwin/arm64": {
    file: `gitea-${GITEA_VERSION}-darwin-10.12-arm64`,
    sha256: "b86287c1bcf624f64a15bc3cbe2d0f34e2e14b96ba4bce086feca2c97f37256d",
  },
  "darwin/x64": {
    file: `gitea-${GITEA_VERSION}-darwin-10.12-amd64`,
    sha256: "8d63b25b92a2b75da26433244a4a2ab6ed59114d6bb49efc2e2c620b9d037768",
  },
  "linux/arm64": {
    file: `gitea-${GITEA_VERSION}-linux-arm64`,
    sha256: "3ab3fac656cb6ebcc0024e46be0825112ae6a156f1f2c8ad7b09e45ded5d3f02",
  },
  "linux/x64": {
    file: `gitea-${GITEA_VERSION}-linux-amd64`,
    sha256: "0faa36d151918f8f7d6e0f3ae67597d1c338583d695add146ac393109d0fc44a",
  },
}

export interface GiteaBinaryForgeOptions {
  /** Override binary path (for tests or pre-installed binary). */
  readonly binaryPath?: string
  /** Override expected SHA-256 hex digest (for tests). */
  readonly expectedSha256?: string
  /** Localhost port to bind Gitea on. Default 3330. */
  readonly port?: number
  /** How long `start` waits for Gitea to answer. Default 60 seconds. */
  readonly readyTimeout?: Duration.Input
  /** Override platform/arch for tests. */
  readonly platform?: string
  readonly arch?: string
}

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")

const sha256Hex = (bytes: Uint8Array): Effect.Effect<string, LocalForgeError> =>
  Effect.tryPromise({
    try: async () => {
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const digest = await crypto.subtle.digest("SHA-256", copy)
      return toHex(digest)
    },
    catch: (e) =>
      new LocalForgeError({
        step: "verify",
        reason: `failed to compute sha256: ${String(e)}`,
      }),
  })

interface AppIniSecrets {
  readonly SECRET_KEY?: string
  readonly INTERNAL_TOKEN?: string
  readonly JWT_SECRET?: string
  readonly LFS_JWT_SECRET?: string
}

const extractIniSecret = (content: string, key: string): string | undefined => {
  const match = content.match(new RegExp(`^[ \\t]*${key}[ \\t]*=[ \\t]*(.+)$`, "m"))
  const value = match?.[1]?.trim()
  return value && value.length > 0 ? value : undefined
}

const extractDockerIniSecrets = (content: string): AppIniSecrets => {
  const SECRET_KEY = extractIniSecret(content, "SECRET_KEY")
  const INTERNAL_TOKEN = extractIniSecret(content, "INTERNAL_TOKEN")
  const JWT_SECRET = extractIniSecret(content, "JWT_SECRET")
  const LFS_JWT_SECRET = extractIniSecret(content, "LFS_JWT_SECRET")
  return {
    ...(SECRET_KEY !== undefined ? { SECRET_KEY } : {}),
    ...(INTERNAL_TOKEN !== undefined ? { INTERNAL_TOKEN } : {}),
    ...(JWT_SECRET !== undefined ? { JWT_SECRET } : {}),
    ...(LFS_JWT_SECRET !== undefined ? { LFS_JWT_SECRET } : {}),
  }
}

const buildAppIni = (opts: {
  readonly port: number
  readonly url: string
  readonly dataDir: string
  readonly secrets?: AppIniSecrets
}): string =>
  [
    "APP_NAME = Agent OS Gitea",
    "RUN_MODE = prod",
    "",
    "[server]",
    "HTTP_ADDR = 127.0.0.1",
    `HTTP_PORT = ${opts.port}`,
    `ROOT_URL = ${opts.url}/`,
    "DISABLE_SSH = true",
    `APP_DATA_PATH = ${opts.dataDir}/data`,
    ...(opts.secrets?.LFS_JWT_SECRET ? [`LFS_JWT_SECRET = ${opts.secrets.LFS_JWT_SECRET}`] : []),
    "",
    "[database]",
    "DB_TYPE = sqlite3",
    `PATH = ${opts.dataDir}/data/gitea.db`,
    "",
    "[repository]",
    `ROOT = ${opts.dataDir}/git/repositories`,
    "",
    "[security]",
    "INSTALL_LOCK = true",
    ...(opts.secrets?.SECRET_KEY ? [`SECRET_KEY = ${opts.secrets.SECRET_KEY}`] : []),
    ...(opts.secrets?.INTERNAL_TOKEN ? [`INTERNAL_TOKEN = ${opts.secrets.INTERNAL_TOKEN}`] : []),
    "",
    ...(opts.secrets?.JWT_SECRET
      ? ["[oauth2]", `JWT_SECRET = ${opts.secrets.JWT_SECRET}`, ""]
      : []),
    "[service]",
    "DISABLE_REGISTRATION = true",
    "",
    "[log]",
    "MODE = file",
    `ROOT_PATH = ${opts.dataDir}/data/log`,
    "",
  ].join("\n")

interface RunningGitea {
  readonly isRunning: Effect.Effect<boolean>
  readonly kill: Effect.Effect<void>
}

const failAt =
  (step: LocalForgeError["step"]) =>
  <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, LocalForgeError> =>
    effect.pipe(
      Effect.mapError((e) => {
        if (e instanceof LocalForgeError) return e
        const message =
          typeof e === "object" && e !== null && "message" in e ? String(e.message) : String(e)
        return new LocalForgeError({ step, reason: message })
      }),
    )

/**
 * `LocalForge` backed by a pinned native Gitea binary managed as a daemon child process.
 * Downloads and verifies the binary from `dl.gitea.com` on first start (or uses
 * `AGENT_OS_GITEA_BIN` when configured). Shuts down the child process when the daemon stops.
 */
export const makeGiteaBinaryForge = (options: GiteaBinaryForgeOptions = {}) =>
  Layer.effect(
    LocalForge,
    Effect.gen(function* () {
      const layerScope = yield* Effect.scope
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const guard = yield* DeviceGuard
      const health = yield* ForgeHealthCheck
      const home = yield* Home
      const http = yield* HttpClient.HttpClient
      const envBin = yield* Config.String("AGENT_OS_GITEA_BIN").pipe(
        Config.option,
        Effect.orElseSucceed(() => Option.none<string>()),
      )

      const port = options.port ?? 3330
      const url = `http://127.0.0.1:${port}`
      const forgeRoot = path.join(home.root, FORGE_DATA_FOLDER)
      const binDir = path.join(forgeRoot, "bin")
      const giteaDir = path.join(forgeRoot, "gitea")
      const dataDir = path.join(giteaDir, "data")
      const configDir = path.join(giteaDir, "config")
      const configPath = path.join(configDir, "app.ini")
      const pidPath = path.join(giteaDir, "gitea.pid")

      const configuredBin = options.binaryPath ?? Option.getOrUndefined(envBin)
      const managedBinPath = path.join(binDir, `gitea-${GITEA_VERSION}`)
      const binPath = configuredBin ?? managedBinPath

      const runningRef = yield* Ref.make<Option.Option<RunningGitea>>(Option.none())
      const oneLifecycleChangeAtATime = yield* Semaphore.make(1)

      const isOurGiteaPid = (pid: number) =>
        spawner
          .spawn(
            ChildProcess.make("ps", ["-p", String(pid), "-o", "command="], { stdin: "ignore" }),
          )
          .pipe(
            Effect.flatMap((p) => Stream.mkString(Stream.decodeText(p.stdout))),
            Effect.scoped,
            Effect.map((cmdLine) => cmdLine.includes(configPath) || cmdLine.includes(binPath)),
            Effect.orElseSucceed(() => false),
          )

      const stopProcess = Effect.gen(function* () {
        const running = yield* Ref.getAndSet(runningRef, Option.none())
        if (Option.isSome(running)) {
          yield* running.value.kill
        }
        const pidExists = yield* fs.exists(pidPath).pipe(Effect.orElseSucceed(() => false))
        if (pidExists) {
          const pidText = yield* fs.readFileString(pidPath).pipe(Effect.orElseSucceed(() => ""))
          const pid = Number.parseInt(pidText.trim(), 10)
          if (Number.isInteger(pid) && pid > 0 && (yield* isOurGiteaPid(pid))) {
            yield* spawner
              .spawn(ChildProcess.make("kill", ["-TERM", String(pid)], { stdin: "ignore" }))
              .pipe(
                Effect.flatMap((p) => p.exitCode),
                Effect.scoped,
                Effect.ignore,
              )
          }
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: inside forgeRoot checked with allowWrite on start
            .remove(pidPath, { force: true })
            .pipe(Effect.ignore)
        }
      })

      yield* Effect.addFinalizer(() => stopProcess)

      const determineAsset = Effect.gen(function* () {
        // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for OS/arch
        const platform = options.platform ?? process.platform
        // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for OS/arch
        const arch = options.arch ?? process.arch
        const asset = GITEA_ASSETS[`${platform}/${arch}`]
        if (asset === undefined) {
          return yield* new LocalForgeError({
            step: "download",
            reason: `unsupported platform ${platform}/${arch}`,
          })
        }
        return {
          file: asset.file,
          sha256: options.expectedSha256 ?? asset.sha256,
          downloadUrl: `https://dl.gitea.com/gitea/${GITEA_VERSION}/${asset.file}`,
        }
      })

      const downloadVerifiedBinary = (asset: {
        readonly file: string
        readonly sha256: string
        readonly downloadUrl: string
      }) =>
        Effect.gen(function* () {
          const buf = yield* http.get(asset.downloadUrl).pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap((res) => res.arrayBuffer),
            failAt("download"),
          )
          const bytes = new Uint8Array(buf)
          const actual = yield* sha256Hex(bytes)
          if (actual !== asset.sha256) {
            return yield* new LocalForgeError({
              step: "verify",
              reason: `sha256 mismatch for ${asset.file}: expected ${asset.sha256}, got ${actual}`,
            })
          }
          return bytes
        })

      const saveBinary = (bytes: Uint8Array) =>
        Effect.gen(function* () {
          yield* guard.allowWrite(binDir).pipe(failAt("download"))
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(binDir) above
            .makeDirectory(binDir, { recursive: true, mode: 0o700 })
            .pipe(failAt("download"))
          const tempPath = `${binPath}.tmp`
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(binDir) above
            .writeFile(tempPath, bytes)
            .pipe(failAt("download"))
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(binDir) above
            .chmod(tempPath, 0o755)
            .pipe(failAt("download"))
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(binDir) above
            .rename(tempPath, binPath)
            .pipe(failAt("download"))
        })

      const ensureBinary = Effect.gen(function* () {
        const exists = yield* fs.exists(binPath).pipe(Effect.orElseSucceed(() => false))
        if (exists) return
        if (configuredBin !== undefined) {
          return yield* new LocalForgeError({
            step: "verify",
            reason: `configured AGENT_OS_GITEA_BIN does not exist: ${configuredBin}`,
          })
        }
        const asset = yield* determineAsset
        const bytes = yield* downloadVerifiedBinary(asset)
        yield* saveBinary(bytes)
      })

      const ensureConfig = Effect.gen(function* () {
        yield* guard.allowWrite(giteaDir).pipe(failAt("configure"))
        for (const dir of [
          dataDir,
          path.join(dataDir, "data"),
          path.join(dataDir, "data", "log"),
          path.join(dataDir, "git", "repositories"),
          configDir,
        ]) {
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(giteaDir) above
            .makeDirectory(dir, { recursive: true, mode: 0o700 })
            .pipe(failAt("configure"))
        }
        // Never overwrite an existing native app.ini (Gitea writes secrets there on first start).
        // If an old rootless Docker app.ini (/var/lib/gitea) is present, back it up and migrate its secrets.
        const cfgExists = yield* fs.exists(configPath).pipe(Effect.orElseSucceed(() => false))
        if (!cfgExists) {
          yield* fs
            // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(giteaDir) above
            .writeFileString(configPath, buildAppIni({ port, url, dataDir }))
            .pipe(failAt("configure"))
        } else {
          const existing = yield* fs.readFileString(configPath).pipe(Effect.orElseSucceed(() => ""))
          if (existing.includes("/var/lib/gitea")) {
            const backupPath = `${configPath}.docker-backup`
            const backupExists = yield* fs
              .exists(backupPath)
              .pipe(Effect.orElseSucceed(() => false))
            if (!backupExists) {
              yield* fs
                // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(giteaDir) above
                .writeFileString(backupPath, existing)
                .pipe(failAt("configure"))
            }
            const secrets = extractDockerIniSecrets(existing)
            yield* fs
              // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(giteaDir) above
              .writeFileString(configPath, buildAppIni({ port, url, dataDir, secrets }))
              .pipe(failAt("configure"))
          }
        }
      })

      const runCli = (step: LocalForgeError["step"], args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const proc = yield* spawner.spawn(
            ChildProcess.make(binPath, [...args, "--config", configPath, "--work-path", dataDir], {
              stdin: "ignore",
              env: { GIT_CONFIG_GLOBAL: undefined },
              extendEnv: true,
            }),
          )
          const [stdout, stderr, code] = yield* Effect.all(
            [
              Stream.mkString(Stream.decodeText(proc.stdout)),
              Stream.mkString(Stream.decodeText(proc.stderr)),
              proc.exitCode,
            ],
            { concurrency: "unbounded" },
          )
          const exit = Number(code)
          if (exit !== 0) {
            return yield* new LocalForgeError({
              step,
              reason: stderr.trim() || `exit ${exit}`,
            })
          }
          return stdout
        }).pipe(Effect.scoped, failAt(step))

      const logFilePath = path.join(dataDir, "data", "log", "gitea.log")

      const waitReady = (
        proc: ChildProcessSpawner.ChildProcessHandle,
        lastErrorLine: Ref.Ref<Option.Option<string>>,
      ) => {
        const pollUntilReady = health.check({ provider: "gitea", url, token: Option.none() }).pipe(
          Effect.filterOrFail(
            (h) => h.reachable,
            (h) => new LocalForgeError({ step: "ready", reason: h.problem ?? "not ready" }),
          ),
          Effect.retry({
            schedule: Schedule.spaced("1 second"),
            while: () => true,
          }),
        )

        const failIfExitedEarly = Effect.gen(function* () {
          const code = yield* proc.exitCode.pipe(Effect.orElseSucceed(() => 1 as never))
          yield* Effect.sleep("20 millis")
          const line = yield* Ref.get(lastErrorLine)
          const detail = Option.getOrElse(line, () => `Gitea exited with code ${Number(code)}`)
          return yield* new LocalForgeError({
            step: "start",
            reason: `${detail} (log: ${logFilePath})`,
          })
        })

        return Effect.raceFirst(pollUntilReady, failIfExitedEarly).pipe(
          Effect.timeoutOrElse({
            duration: options.readyTimeout ?? "60 seconds",
            orElse: () =>
              Effect.gen(function* () {
                const line = yield* Ref.get(lastErrorLine)
                const hint = Option.isSome(line) ? `: ${line.value}` : ""
                return yield* new LocalForgeError({
                  step: "ready",
                  reason: `Gitea did not answer at ${url}${hint} (log: ${logFilePath})`,
                })
              }),
          }),
        )
      }

      const state = Effect.gen(function* () {
        const binExists = yield* fs.exists(binPath).pipe(Effect.orElseSucceed(() => false))
        if (!binExists) return "absent" as const
        const tracked = yield* Ref.get(runningRef)
        if (Option.isSome(tracked)) {
          const alive = yield* tracked.value.isRunning
          if (alive) return "running" as const
          yield* Ref.set(runningRef, Option.none())
        }
        const h = yield* health.check({ provider: "gitea", url, token: Option.none() })
        if (h.reachable) return "running" as const
        const cfgExists = yield* fs.exists(configPath).pipe(Effect.orElseSucceed(() => false))
        return cfgExists ? ("stopped" as const) : ("absent" as const)
      })

      const start = Effect.gen(function* () {
        yield* ensureBinary
        const alreadyUp = yield* health
          .check({ provider: "gitea", url, token: Option.none() })
          .pipe(Effect.map((h) => h.reachable))
        if (alreadyUp) return { url }

        yield* ensureConfig
        yield* stopProcess
        const procScope = yield* Scope.fork(layerScope)
        const proc = yield* spawner
          .spawn(
            ChildProcess.make(binPath, ["web", "--config", configPath, "--work-path", dataDir], {
              stdin: "ignore",
              stdout: "pipe",
              stderr: "pipe",
              env: { GIT_CONFIG_GLOBAL: undefined },
              extendEnv: true,
            }),
          )
          .pipe(Scope.provide(procScope), failAt("start"))
        const lastErrorLine = yield* Ref.make<Option.Option<string>>(Option.none())
        const drainOutput = (stream: Stream.Stream<Uint8Array, unknown>) =>
          stream.pipe(
            Stream.decodeText(),
            Stream.splitLines,
            Stream.runForEach((line) => {
              const trimmed = line.trim()
              if (trimmed.length === 0) return Effect.void
              return Ref.update(lastErrorLine, (prev) =>
                trimmed.includes("[F]") || trimmed.includes("[E]") || Option.isNone(prev)
                  ? Option.some(trimmed)
                  : prev,
              )
            }),
            Effect.ignore,
            Effect.forkIn(procScope),
          )
        yield* drainOutput(proc.stdout)
        yield* drainOutput(proc.stderr)
        yield* Ref.set(
          runningRef,
          Option.some({
            isRunning: proc.isRunning.pipe(Effect.orElseSucceed(() => false)),
            kill: proc
              .kill()
              .pipe(Effect.andThen(Scope.close(procScope, Exit.void)), Effect.ignore),
          }),
        )
        yield* fs
          // biome-ignore lint/plugin/fs-write-via-guard: inside giteaDir checked with allowWrite in ensureConfig
          .writeFileString(pidPath, String(proc.pid), { mode: 0o600 })
          .pipe(Effect.ignore)
        yield* waitReady(proc, lastErrorLine).pipe(Effect.tapError(() => stopProcess))
        return { url }
      }).pipe(Semaphore.withPermits(oneLifecycleChangeAtATime, 1))

      const issueToken = Effect.gen(function* () {
        const admins = yield* runCli("user", ["admin", "user", "list", "--admin"])
        const hasAdmin = admins
          .split("\n")
          .slice(1)
          .some((line) => line.trim().split(/\s+/)[1] === GITEA_USER)
        if (!hasAdmin) {
          yield* runCli("user", [
            "admin",
            "user",
            "create",
            "--admin",
            "--username",
            GITEA_USER,
            "--email",
            "agent-os@localhost",
            "--random-password",
            "--must-change-password=false",
          ])
        }
        const suffix = (yield* Random.nextInt).toString(36)
        const tokenOut = yield* runCli("token", [
          "admin",
          "user",
          "generate-access-token",
          "--username",
          GITEA_USER,
          "--token-name",
          `agent-os-${suffix}`,
          "--scopes",
          TOKEN_SCOPES.join(","),
          "--raw",
        ])
        const token = tokenOut.trim()
        if (!/^[0-9a-f]{40}$/i.test(token)) {
          return yield* new LocalForgeError({
            step: "token",
            reason: "Gitea returned an unexpected token format",
          })
        }
        return { user: GITEA_USER, token: Redacted.make(token) }
      })

      const remove = Effect.gen(function* () {
        yield* stopProcess
        yield* guard.allowWrite(forgeRoot).pipe(failAt("remove"))
        yield* fs
          // biome-ignore lint/plugin/fs-write-via-guard: checked with guard.allowWrite(forgeRoot) above
          .remove(binDir, { recursive: true, force: true })
          .pipe(failAt("remove"))
      }).pipe(Semaphore.withPermits(oneLifecycleChangeAtATime, 1))

      return LocalForge.of({
        state,
        start,
        issueToken,
        stop: Semaphore.withPermits(oneLifecycleChangeAtATime, 1)(stopProcess),
        remove,
      })
    }),
  )

export const GiteaBinaryForgeLive = makeGiteaBinaryForge()
