import {
  Config,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Random,
  Redacted,
  Schedule,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home, searchPathWithDockerDesktop } from "../../device/index.ts"
import { DockerUnavailable, LocalForgeContainerError } from "../Errors.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { FORGE_DATA_FOLDER, LocalForgeContainer } from "../LocalForgeContainer.ts"

/**
 * The pinned Gitea image: the rootless variant. It runs as the given host user (no root in the
 * container, no SSH server), so every file in the data folder belongs to the user.
 * Change it in its own PR, after a test with the new version.
 */
export const GITEA_IMAGE = "docker.gitea.com/gitea:1.26.4-rootless"
export const CONTAINER_NAME = "agent-os-gitea"
/** The Gitea admin user that owns Agent OS tokens. */
export const GITEA_USER = "agent-os"
/**
 * Least privilege: what Agent OS needs for repos and PRs. Gitea asks for `write:user` to make a
 * repo (`POST /user/repos`); it also gives `read:user`.
 */
export const TOKEN_SCOPES = ["write:repository", "write:user"] as const

export interface GiteaContainerOptions {
  /** Container name. Default `agent-os-gitea`. Tests use another name. */
  readonly name?: string
  /** The docker command. Default `docker` on the PATH. */
  readonly docker?: string
  /** Host port, bound to 127.0.0.1 only. Default 3330. */
  readonly port?: number
  readonly image?: string
  /** How long `start` waits for Gitea to answer. Default 60 seconds. */
  readonly readyTimeout?: Duration.Input
  /** Host user and group for the files in the data folder. Default: this process's user. */
  readonly owner?: { readonly uid: number; readonly gid: number } | undefined
}

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** Docker answered that the engine is not there (not that a command failed). */
const ENGINE_DOWN =
  /cannot connect to the docker daemon|failed to connect to the docker api|is the docker daemon running|error during connect/i
const NO_SUCH = /no such (container|object)/i

const thisUser = (): { uid: number; gid: number } | undefined => {
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for the user id; the rootless Gitea runs as this user so the data folder stays ours
  const p = process
  return typeof p.getuid === "function" && typeof p.getgid === "function"
    ? { uid: p.getuid(), gid: p.getgid() }
    : undefined
}

/**
 * `LocalForgeContainer` for Gitea, through the `docker` CLI (so it follows the user's Docker
 * context: Docker Desktop, Colima, OrbStack). See `LocalForgeContainer` for the rules.
 * Needs ChildProcessSpawner, FileSystem, Path, Home, DeviceGuard and ForgeHealthCheck.
 *
 * Secrets: the admin password is random and is never read; the token comes from stdout only,
 * is wrapped in `Redacted` at once, and is never in a log, an error or a command argument.
 * Error reasons use stderr only.
 */
export const makeGiteaLocalForgeContainer = (options: GiteaContainerOptions = {}) =>
  Layer.effect(
    LocalForgeContainer,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const guard = yield* DeviceGuard
      const health = yield* ForgeHealthCheck
      const home = yield* Home
      const processPath = yield* Config.String("PATH").pipe(Effect.orElseSucceed(() => ""))
      const searchPath = searchPathWithDockerDesktop(processPath, home.userHome)
      const dataDir = path.join(home.root, FORGE_DATA_FOLDER, "gitea")
      const docker = options.docker ?? "docker"
      const name = options.name ?? CONTAINER_NAME
      const port = options.port ?? 3330
      const url = `http://127.0.0.1:${port}`
      const owner = "owner" in options ? options.owner : thisUser()

      /** Runs `docker <args>`. A docker that cannot start, or no engine, is DockerUnavailable. */
      const run = (args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const proc = yield* spawner.spawn(
            ChildProcess.make(docker, [...args], {
              stdin: "ignore",
              env: { PATH: searchPath },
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
          return { code: Number(code), stdout, stderr: stderr.trim() } satisfies Run
        }).pipe(
          Effect.scoped,
          Effect.mapError(
            (e) => new DockerUnavailable({ reason: `cannot run ${docker}: ${e.message}` }),
          ),
          Effect.filterOrFail(
            (r) => !(r.code !== 0 && ENGINE_DOWN.test(r.stderr)),
            (r) => new DockerUnavailable({ reason: r.stderr }),
          ),
        )

      /** Runs and fails with the step when the exit code is not 0. */
      const must = (step: LocalForgeContainerError["step"], args: ReadonlyArray<string>) =>
        run(args).pipe(
          Effect.filterOrFail(
            (r) => r.code === 0,
            (r) => new LocalForgeContainerError({ step, reason: r.stderr || `exit ${r.code}` }),
          ),
        )

      const state = Effect.flatMap(
        run(["container", "inspect", "--format", "{{.State.Running}}", name]),
        (r) =>
          r.code === 0
            ? Effect.succeed(
                r.stdout.trim() === "true" ? ("running" as const) : ("stopped" as const),
              )
            : NO_SUCH.test(r.stderr)
              ? Effect.succeed("absent" as const)
              : Effect.fail(new LocalForgeContainerError({ step: "inspect", reason: r.stderr })),
      )

      const makeDataDir = Effect.gen(function* () {
        yield* guard.allowWrite(dataDir)
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        yield* fs.makeDirectory(path.join(dataDir, "data"), { recursive: true, mode: 0o700 })
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        yield* fs.makeDirectory(path.join(dataDir, "config"), { recursive: true, mode: 0o700 })
      }).pipe(
        Effect.mapError((e) => new LocalForgeContainerError({ step: "create", reason: e.message })),
      )

      const create = Effect.gen(function* () {
        yield* makeDataDir
        yield* must("create", [
          "run",
          "--detach",
          "--name",
          name,
          "--publish",
          `127.0.0.1:${port}:3000`,
          // A host user id has no name in the container; USER=git makes Gitea's run-user check pass.
          ...(owner === undefined
            ? []
            : ["--user", `${owner.uid}:${owner.gid}`, "--env", "USER=git"]),
          "--volume",
          `${dataDir}/data:/var/lib/gitea`,
          "--volume",
          `${dataDir}/config:/etc/gitea`,
          "--env",
          "GITEA__security__INSTALL_LOCK=true",
          "--env",
          "GITEA__service__DISABLE_REGISTRATION=true",
          "--env",
          "GITEA__server__DISABLE_SSH=true",
          "--env",
          `GITEA__server__ROOT_URL=${url}/`,
          "--env",
          "GITEA__server__HTTP_PORT=3000",
          options.image ?? GITEA_IMAGE,
        ])
      })

      /** Polls the version endpoint each second until it answers or the time limit ends. */
      const waitReady = health.check({ provider: "gitea", url, token: Option.none() }).pipe(
        Effect.flatMap((h) =>
          h.reachable
            ? Effect.void
            : Effect.fail(
                new LocalForgeContainerError({ step: "ready", reason: h.problem ?? "not ready" }),
              ),
        ),
        Effect.retry(Schedule.spaced("1 second")),
        Effect.timeoutOrElse({
          duration: options.readyTimeout ?? Duration.seconds(60),
          orElse: () =>
            Effect.fail(
              new LocalForgeContainerError({
                step: "ready",
                reason: `Gitea did not answer at ${url} in time. See: docker logs ${name}`,
              }),
            ),
        }),
      )

      const exec = (step: LocalForgeContainerError["step"], args: ReadonlyArray<string>) =>
        must(step, ["exec", name, "gitea", "admin", "user", ...args])

      return LocalForgeContainer.of({
        state,
        start: Effect.gen(function* () {
          const now = yield* state
          if (now === "absent") yield* create
          if (now === "stopped") yield* must("start", ["start", name])
          yield* waitReady
          return { url }
        }),
        issueToken: Effect.gen(function* () {
          const users = yield* exec("user", ["list", "--admin"])
          const exists = users.stdout
            .split(/\r?\n/)
            .some((line) => line.split(/\s+/)[1] === GITEA_USER)
          if (!exists) {
            // The random password is printed on stdout; we never read it.
            yield* exec("user", [
              "create",
              "--admin",
              "--username",
              GITEA_USER,
              "--email",
              `${GITEA_USER}@localhost`,
              "--random-password",
              "--must-change-password=false",
            ])
          }
          const tokenName = `agent-os-${(yield* Random.nextInt).toString(36)}`
          const made = yield* exec("token", [
            "generate-access-token",
            "--username",
            GITEA_USER,
            "--token-name",
            tokenName,
            "--scopes",
            TOKEN_SCOPES.join(","),
            "--raw",
          ])
          const token = made.stdout.trim()
          if (!/^[0-9a-f]{40}$/i.test(token)) {
            return yield* new LocalForgeContainerError({
              step: "token",
              reason: "Gitea did not print a token in the expected form",
            })
          }
          return { user: GITEA_USER, token: Redacted.make(token) }
        }),
        stop: Effect.flatMap(state, (now) =>
          now === "running" ? Effect.asVoid(must("stop", ["stop", name])) : Effect.void,
        ),
        remove: Effect.flatMap(state, (now) =>
          now === "absent" ? Effect.void : Effect.asVoid(must("remove", ["rm", "--force", name])),
        ),
      })
    }),
  )

/** The default: `docker` on the PATH, port 3330, the pinned image. */
export const GiteaLocalForgeContainerLive = makeGiteaLocalForgeContainer()
