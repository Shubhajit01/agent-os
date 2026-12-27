import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, DateTime, Deferred, Effect, Fiber, Layer, Redacted, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home } from "../../device/index.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { LocalForge } from "../LocalForge.ts"
import { ForgeHealthCheckLive } from "./ForgeHealthCheckLive.ts"
import { GITEA_USER, GITEA_VERSION, makeGiteaBinaryForge } from "./GiteaBinaryForgeLive.ts"

const makeTempHome = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-os-gitea-bin-"))
  return {
    root,
    socketPath: `${root}/daemon.sock`,
    pidPath: `${root}/daemon.pid`,
    logPath: `${root}/daemon.log`,
    userHome: root,
  }
}

const makeFakeTestEnv = (
  opts: {
    readonly shaOverride?: string
    readonly hasExistingAdmin?: boolean
    readonly webExitCode?: number
    readonly webStderr?: string
    readonly psOutput?: string
    readonly startGate?: Deferred.Deferred<void>
  } = {},
) => {
  const home = makeTempHome()
  const binaryBytes = new TextEncoder().encode("#!/bin/sh\necho fake-gitea\n")
  const realSha = createHash("sha256").update(binaryBytes).digest("hex")

  const spawned: string[] = []
  let healthy = false
  let running = false
  let killed = false
  const killedPids: number[] = []

  const fakeHttp = HttpClient.make((req) =>
    Effect.succeed(HttpClientResponse.fromWeb(req, new Response(binaryBytes, { status: 200 }))),
  )

  const fakeSpawner = Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((cmd) =>
      Effect.gen(function* () {
        const command = "command" in cmd ? String(cmd.command) : ""
        const args = "args" in cmd && Array.isArray(cmd.args) ? (cmd.args as string[]) : []
        if (command === "ps") {
          return {
            pid: 99991 as never,
            stdin: undefined as never,
            stdout: Stream.succeed(
              new TextEncoder().encode(
                opts.psOutput ??
                  `${path.join(home.root, "forge", "bin", `gitea-${GITEA_VERSION}`)} web\n`,
              ),
            ),
            stderr: Stream.empty,
            all: Stream.empty,
            exitCode: Effect.succeed(0 as never),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
          } as unknown as ChildProcessSpawner.ChildProcessHandle
        }
        if (command === "kill") {
          const pidArg = Number(args.at(-1))
          if (Number.isInteger(pidArg)) killedPids.push(pidArg)
          healthy = false
          running = false
          return {
            pid: 99992 as never,
            stdin: undefined as never,
            stdout: Stream.empty,
            stderr: Stream.empty,
            all: Stream.empty,
            exitCode: Effect.succeed(0 as never),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
          } as unknown as ChildProcessSpawner.ChildProcessHandle
        }

        spawned.push(args.join(" "))
        let stdout = ""
        let stderr = ""
        let exitCode = Effect.never as Effect.Effect<never>
        if (args.includes("list")) {
          stdout = opts.hasExistingAdmin
            ? "ID Username Email\n1 agent-os agent-os@localhost\n"
            : "ID Username Email\n"
          exitCode = Effect.succeed(0 as never)
        } else if (args.includes("generate-access-token")) {
          stdout = `${"a".repeat(40)}\n`
          exitCode = Effect.succeed(0 as never)
        } else if (args[0] === "admin") {
          exitCode = Effect.succeed(0 as never)
        } else if (args[0] === "web") {
          if (opts.startGate) yield* Deferred.await(opts.startGate)
          if (opts.webExitCode !== undefined && opts.webExitCode !== 0) {
            stderr = opts.webStderr ?? "address already in use\n"
            exitCode = Effect.succeed(opts.webExitCode as never)
            running = false
            healthy = false
          } else {
            running = true
            healthy = true
          }
        }
        return {
          pid: 42424 as never,
          stdin: undefined as never,
          stdout: Stream.succeed(new TextEncoder().encode(stdout)),
          stderr: Stream.succeed(new TextEncoder().encode(stderr)),
          all: Stream.empty,
          exitCode,
          isRunning: Effect.sync(() => running),
          kill: () =>
            Effect.sync(() => {
              killed = true
              running = false
              healthy = false
            }),
        } as unknown as ChildProcessSpawner.ChildProcessHandle
      }),
    ),
  )

  const layer = makeGiteaBinaryForge({
    platform: "darwin",
    arch: "arm64",
    expectedSha256: opts.shaOverride ?? realSha,
    readyTimeout: "2 seconds",
  }).pipe(
    Layer.provide([
      BunServices.layer,
      ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
      Layer.succeed(Home, home),
      Layer.succeed(DeviceGuard, {
        state: Effect.succeed("ready" as const),
        setup: () => Effect.die("unused"),
        ensureReady: Effect.void,
        allowWrite: () => Effect.void,
        removeHome: () => Effect.void,
      }),
      Layer.succeed(ForgeHealthCheck, {
        check: () =>
          Effect.map(DateTime.now, (checkedAt) => ({
            reachable: healthy,
            authenticated: false,
            checkedAt,
          })),
      }),
      Layer.succeed(HttpClient.HttpClient, fakeHttp),
      fakeSpawner,
    ]),
  )

  const run = <A, E>(f: (lf: LocalForge["Service"]) => Effect.Effect<A, E>) =>
    Effect.runPromise(Effect.scoped(Effect.flatMap(LocalForge, f).pipe(Effect.provide(layer))))

  return {
    home,
    spawned,
    killedPids,
    wasKilled: () => killed,
    setRunning: (v: boolean) => {
      running = v
      healthy = v
    },
    run,
    cleanup: () => fs.rmSync(home.root, { recursive: true, force: true }),
  }
}

describe("GiteaBinaryForgeLive", () => {
  test("downloads, verifies, configures, and starts", async () => {
    const env = makeFakeTestEnv()
    try {
      expect(await env.run((lf) => lf.state)).toBe("absent")
      const started = await env.run((lf) =>
        Effect.gen(function* () {
          const s = yield* lf.start
          expect(yield* lf.state).toBe("running")
          return s
        }),
      )
      expect(started.url).toBe("http://127.0.0.1:3330")
      const cfg = fs.readFileSync(
        path.join(env.home.root, "forge", "gitea", "config", "app.ini"),
        "utf8",
      )
      expect(cfg).toContain("gitea.db")
      expect(cfg).toContain("git/repositories")
    } finally {
      env.cleanup()
    }
  })

  test("rejects binary download when sha256 does not match", async () => {
    const env = makeFakeTestEnv({ shaOverride: "0".repeat(64) })
    try {
      const err = await env.run((lf) => Effect.flip(lf.start))
      expect(err).toMatchObject({ _tag: "LocalForgeError", step: "verify" })
    } finally {
      env.cleanup()
    }
  })

  test("second start while running preserves app.ini secrets and spawns only once", async () => {
    const env = makeFakeTestEnv()
    try {
      await env.run((lf) =>
        Effect.gen(function* () {
          yield* lf.start
          const cfgPath = path.join(env.home.root, "forge", "gitea", "config", "app.ini")
          fs.appendFileSync(cfgPath, "INTERNAL_TOKEN = secret123\n")
          yield* lf.start
          expect(fs.readFileSync(cfgPath, "utf8")).toContain("INTERNAL_TOKEN = secret123")
        }),
      )
      expect(env.spawned.filter((s) => s.startsWith("web"))).toHaveLength(1)
    } finally {
      env.cleanup()
    }
  })

  test("stop after daemon crash kills the PID recorded in gitea.pid when ps confirms it", async () => {
    const env = makeFakeTestEnv()
    try {
      const pidPath = path.join(env.home.root, "forge", "gitea", "gitea.pid")
      fs.mkdirSync(path.dirname(pidPath), { recursive: true })
      fs.writeFileSync(pidPath, "42424")
      await env.run((lf) => lf.stop)
      expect(env.killedPids).toEqual([42424])
      expect(fs.existsSync(pidPath)).toBe(false)
    } finally {
      env.cleanup()
    }
  })

  test("concurrent start calls spawn only once", async () => {
    const gate = Deferred.makeUnsafe<void>()
    const env = makeFakeTestEnv({ startGate: gate })
    try {
      await env.run((lf) =>
        Effect.gen(function* () {
          const both = yield* Effect.forkChild(
            Effect.all([lf.start, lf.start], { concurrency: "unbounded" }),
          )
          yield* Effect.sleep("10 millis")
          yield* Deferred.succeed(gate, undefined)
          yield* Fiber.join(both)
          yield* lf.stop
        }),
      )
      expect(env.spawned.filter((s) => s.startsWith("web"))).toHaveLength(1)
      expect(env.wasKilled()).toBe(true)
    } finally {
      env.cleanup()
    }
  })

  test("state returns stopped when process died or when start fails", async () => {
    const env = makeFakeTestEnv({ webExitCode: 1, webStderr: "port 3330 in use\n" })
    try {
      const result = await env.run((lf) =>
        Effect.gen(function* () {
          const err = yield* Effect.flip(lf.start)
          const st = yield* lf.state
          return { err, st }
        }),
      )
      expect(result.err).toMatchObject({ _tag: "LocalForgeError", step: "start" })
      expect(result.err.reason).toContain("port 3330 in use")
      expect(result.st).toBe("stopped")
    } finally {
      env.cleanup()
    }
  })

  test("issueToken creates admin user when missing and returns Redacted token", async () => {
    const env = makeFakeTestEnv()
    try {
      const token = await env.run((lf) =>
        Effect.gen(function* () {
          yield* lf.start
          return yield* lf.issueToken
        }),
      )
      expect(token.user).toBe(GITEA_USER)
      expect(Redacted.value(token.token)).toBe("a".repeat(40))
      expect(env.spawned.some((s) => s.includes("admin user create"))).toBe(true)
    } finally {
      env.cleanup()
    }
  })

  test("remove deletes binDir while keeping gitea data", async () => {
    const env = makeFakeTestEnv()
    try {
      await env.run((lf) =>
        Effect.gen(function* () {
          yield* lf.start
          yield* lf.remove
        }),
      )
      expect(fs.existsSync(path.join(env.home.root, "forge", "bin"))).toBe(false)
      expect(fs.existsSync(path.join(env.home.root, "forge", "gitea", "config", "app.ini"))).toBe(
        true,
      )
    } finally {
      env.cleanup()
    }
  })

  test("migrates legacy rootless Docker app.ini while keeping secrets and backing it up", async () => {
    const env = makeFakeTestEnv()
    try {
      const cfgPath = path.join(env.home.root, "forge", "gitea", "config", "app.ini")
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true })
      fs.writeFileSync(
        cfgPath,
        [
          "RUN_USER = git",
          "[server]",
          "HTTP_PORT = 3000",
          "LFS_JWT_SECRET = lfs-sec",
          "[database]",
          "PATH = /var/lib/gitea/data/gitea.db",
          "[security]",
          "SECRET_KEY =   ",
          "[service]",
          "DISABLE_REGISTRATION = true",
          "[security]",
          "INTERNAL_TOKEN = int-tok",
          "[oauth2]",
          "JWT_SECRET = jwt-sec",
        ].join("\n"),
      )
      await env.run((lf) => lf.start)
      const migrated = fs.readFileSync(cfgPath, "utf8")
      expect(migrated).not.toContain("/var/lib/gitea")
      expect(migrated).toContain("HTTP_ADDR = 127.0.0.1")
      expect(migrated).not.toMatch(/^SECRET_KEY\s*=\s*\[service\]/m)
      expect(migrated).toContain("INTERNAL_TOKEN = int-tok")
      expect(migrated).toContain("JWT_SECRET = jwt-sec")
      expect(migrated).toContain("LFS_JWT_SECRET = lfs-sec")
      expect(fs.existsSync(`${cfgPath}.docker-backup`)).toBe(true)
    } finally {
      env.cleanup()
    }
  })

  const realBin = process.env.AGENT_OS_GITEA_BIN
  test.skipIf(!realBin)(
    "real binary: start, issueToken, push, second start, push, stop",
    async () => {
      const home = makeTempHome()
      const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-os-gitea-repo-"))
      try {
        const layer = makeGiteaBinaryForge({
          ...(realBin !== undefined ? { binaryPath: realBin } : {}),
          port: 13330,
          readyTimeout: "30 seconds",
        }).pipe(
          Layer.provide([
            BunServices.layer,
            FetchHttpClient.layer,
            Layer.succeed(Home, home),
            Layer.succeed(DeviceGuard, {
              state: Effect.succeed("ready" as const),
              setup: () => Effect.die("unused"),
              ensureReady: Effect.void,
              allowWrite: () => Effect.void,
              removeHome: () => Effect.void,
            }),
            ForgeHealthCheckLive.pipe(Layer.provide(FetchHttpClient.layer)),
          ]),
        )
        const token = await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const lf = yield* LocalForge
              yield* lf.start
              const tok = yield* lf.issueToken
              const tokVal = Redacted.value(tok.token)
              expect(tokVal).toMatch(/^[0-9a-f]{40}$/i)

              const createRes = yield* Effect.tryPromise(() =>
                fetch("http://127.0.0.1:13330/api/v1/user/repos", {
                  method: "POST",
                  headers: {
                    Authorization: `token ${tokVal}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ name: "smoke", auto_init: false }),
                }),
              )
              expect(createRes.status).toBe(201)

              const remoteUrl = `http://${tok.user}:${tokVal}@127.0.0.1:13330/${tok.user}/smoke.git`
              const runGit = (args: string[]) =>
                Bun.spawnSync(["git", "-C", repoDir, ...args], {
                  env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
                })
              expect(runGit(["init", "-b", "main"]).exitCode).toBe(0)
              expect(runGit(["config", "user.name", "Test"]).exitCode).toBe(0)
              expect(runGit(["config", "user.email", "test@example.com"]).exitCode).toBe(0)
              fs.writeFileSync(path.join(repoDir, "a.txt"), "one\n")
              expect(runGit(["add", "a.txt"]).exitCode).toBe(0)
              expect(runGit(["commit", "-m", "one"]).exitCode).toBe(0)
              expect(runGit(["push", remoteUrl, "HEAD:refs/heads/one"]).exitCode).toBe(0)

              yield* lf.start
              expect(yield* lf.state).toBe("running")

              fs.writeFileSync(path.join(repoDir, "b.txt"), "two\n")
              expect(runGit(["add", "b.txt"]).exitCode).toBe(0)
              expect(runGit(["commit", "-m", "two"]).exitCode).toBe(0)
              expect(runGit(["push", remoteUrl, "HEAD:refs/heads/two"]).exitCode).toBe(0)

              yield* lf.stop
              expect(yield* lf.state).toBe("stopped")
              return tokVal
            }).pipe(Effect.provide(layer)),
          ),
        )
        expect(token).toHaveLength(40)
      } finally {
        fs.rmSync(home.root, { recursive: true, force: true })
        fs.rmSync(repoDir, { recursive: true, force: true })
      }
    },
    60_000,
  )
})
