import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Redacted } from "effect"
import { ForgeHealthCheck } from "../../src/forge/ForgeHealthCheck.ts"
import {
  CONTAINER_NAME,
  GITEA_IMAGE,
  type GiteaContainerOptions,
  makeGiteaLocalForgeContainer,
} from "../../src/forge/GiteaLocalForgeContainerLive.ts"
import { LocalForgeContainer } from "../../src/forge/LocalForgeContainer.ts"
import { DeviceGuard, WriteOutsideAllowed } from "../../src/platform/DeviceGuard.ts"
import { Home } from "../../src/platform/Home.ts"

const TOKEN = "0123456789abcdef0123456789abcdef01234567"

let dir: string
let root: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agent-os-fake-docker-"))
  root = join(dir, "home")
  await writeFile(join(dir, "state"), "absent")
  await writeFile(join(dir, "users"), "")
  await writeFile(join(dir, "log"), "")
  // A fake docker CLI: keeps the container state in files, logs each call's arguments.
  await writeFile(
    join(dir, "docker"),
    `#!/bin/sh
D="${dir}"
echo "$*" >> "$D/log"
if [ -f "$D/down" ]; then
  echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2
  exit 1
fi
case "$1" in
  container)
    s=$(cat "$D/state")
    if [ "$s" = absent ]; then echo "Error: No such container: ${CONTAINER_NAME}" >&2; exit 1; fi
    if [ "$s" = running ]; then echo true; else echo false; fi ;;
  run) echo running > "$D/state"; echo 3f2a ;;
  start) echo running > "$D/state" ;;
  stop) echo stopped > "$D/state" ;;
  exec)
    case "$*" in
      *"list --admin"*) printf 'ID\\tUsername\\tEmail\\tIsActive\\tIsAdmin\\t2FA\\n'; cat "$D/users" ;;
      *"user create"*) printf '1\\tagent-os\\tagent-os@localhost\\ttrue\\ttrue\\tfalse\\n' >> "$D/users"; echo "generated random password is 'pw-never-read'" ;;
      *generate-access-token*) if [ -f "$D/badtoken" ]; then echo "oops"; else echo "${TOKEN}"; fi ;;
    esac ;;
esac
`,
  )
  await chmod(join(dir, "docker"), 0o755)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

/** Health: reachable once the fake container is running. */
const health = Layer.succeed(ForgeHealthCheck, {
  check: () =>
    Effect.promise(() => readFile(join(dir, "state"), "utf8")).pipe(
      Effect.flatMap((s) =>
        Effect.map(DateTime.now, (checkedAt) => ({
          reachable: s.trim() === "running",
          authenticated: false,
          checkedAt,
        })),
      ),
    ),
})

const run = <A, E>(
  body: Effect.Effect<A, E, LocalForgeContainer>,
  options: GiteaContainerOptions = {},
) =>
  Effect.runPromise(
    body.pipe(
      Effect.provide(
        makeGiteaLocalForgeContainer({
          docker: join(dir, "docker"),
          owner: { uid: 1234, gid: 5678 },
          readyTimeout: "3 seconds",
          ...options,
        }).pipe(
          Layer.provide([
            health,
            BunServices.layer,
            Layer.succeed(Home, {
              root,
              socketPath: join(root, "daemon.sock"),
              pidPath: join(root, "daemon.pid"),
              logPath: join(root, "daemon.log"),
              projectsDir: join(root, "projects"),
              projectDir: (p) => join(root, "projects", p),
            }),
            Layer.succeed(DeviceGuard, {
              state: Effect.succeed("ready" as const),
              setup: () => Effect.void,
              ensureReady: Effect.void,
              allowWrite: (path) =>
                path.startsWith(`${root}/`)
                  ? Effect.void
                  : Effect.fail(new WriteOutsideAllowed({ path })),
              linkProject: () => Effect.succeed(""),
              unlinkProject: () => Effect.void,
            }),
          ]),
        ),
      ),
    ),
  )

const use = <A, E>(f: (c: LocalForgeContainer["Service"]) => Effect.Effect<A, E>) =>
  Effect.flatMap(LocalForgeContainer, f)

const calls = async () => (await readFile(join(dir, "log"), "utf8")).trim().split("\n")

describe("GiteaLocalForgeContainerLive (fake docker)", () => {
  test("state follows the container: absent, running, stopped", async () => {
    expect(await run(use((c) => c.state))).toBe("absent")
    await writeFile(join(dir, "state"), "running")
    expect(await run(use((c) => c.state))).toBe("running")
    await writeFile(join(dir, "state"), "stopped")
    expect(await run(use((c) => c.state))).toBe("stopped")
  })

  test("start when absent: makes the data folder, runs the container on 127.0.0.1 only", async () => {
    const started = await run(use((c) => c.start))
    expect(started).toEqual({ url: "http://127.0.0.1:3330" })
    expect((await stat(join(root, "forge", "gitea"))).mode & 0o777).toBe(0o700)
    const runCall = (await calls()).find((c) => c.startsWith("run "))
    expect(runCall).toContain(`--name ${CONTAINER_NAME}`)
    expect(runCall).toContain("--publish 127.0.0.1:3330:3000")
    expect(runCall).toContain(`--volume ${join(root, "forge", "gitea", "data")}:/var/lib/gitea`)
    expect(runCall).toContain(`--volume ${join(root, "forge", "gitea", "config")}:/etc/gitea`)
    expect(runCall).toContain("--user 1234:5678 --env USER=git")
    expect(runCall).toContain("GITEA__security__INSTALL_LOCK=true")
    expect(runCall).toContain("GITEA__service__DISABLE_REGISTRATION=true")
    expect(runCall).toContain("GITEA__server__DISABLE_SSH=true")
    expect(runCall).toEndWith(GITEA_IMAGE)
  })

  test("start when stopped: docker start, no new container; when running: nothing", async () => {
    await writeFile(join(dir, "state"), "stopped")
    await run(use((c) => c.start))
    await run(use((c) => c.start))
    const done = await calls()
    expect(done.filter((c) => c.startsWith("start "))).toEqual([`start ${CONTAINER_NAME}`])
    expect(done.some((c) => c.startsWith("run "))).toBe(false)
  })

  test("a custom port is used for the bind and the URL", async () => {
    expect(
      await run(
        use((c) => c.start),
        { port: 4444 },
      ),
    ).toEqual({ url: "http://127.0.0.1:4444" })
    expect((await calls()).find((c) => c.startsWith("run "))).toContain("127.0.0.1:4444:3000")
  })

  test("not ready in time is a LocalForgeContainerError at step ready", async () => {
    // The fake runs the container but the forge never answers.
    const neverReady = Layer.succeed(ForgeHealthCheck, {
      check: () =>
        Effect.map(DateTime.now, (checkedAt) => ({
          reachable: false,
          authenticated: false,
          checkedAt,
        })),
    })
    const error = await Effect.runPromise(
      Effect.flip(use((c) => c.start)).pipe(
        Effect.provide(
          makeGiteaLocalForgeContainer({
            docker: join(dir, "docker"),
            readyTimeout: "1500 millis",
          }).pipe(
            Layer.provide([
              neverReady,
              BunServices.layer,
              Layer.succeed(Home, {
                root,
                socketPath: "",
                pidPath: "",
                logPath: "",
                projectsDir: "",
                projectDir: () => "",
              }),
              Layer.succeed(DeviceGuard, {
                state: Effect.succeed("ready" as const),
                setup: () => Effect.void,
                ensureReady: Effect.void,
                allowWrite: () => Effect.void,
                linkProject: () => Effect.succeed(""),
                unlinkProject: () => Effect.void,
              }),
            ]),
          ),
        ),
      ),
    )
    expect(error).toMatchObject({ _tag: "LocalForgeContainerError", step: "ready" })
    expect(error.reason).toContain(`docker logs ${CONTAINER_NAME}`)
  })

  test("issueToken: makes the admin user once, then a token with least scopes", async () => {
    await writeFile(join(dir, "state"), "running")
    const first = await run(use((c) => c.issueToken))
    const second = await run(use((c) => c.issueToken))
    expect(first.user).toBe("agent-os")
    expect(Redacted.value(first.token)).toBe(TOKEN)
    expect(String(first.token)).not.toContain(TOKEN)
    expect(Redacted.value(second.token)).toBe(TOKEN)
    const done = await calls()
    expect(done.filter((c) => c.includes("user create"))).toHaveLength(1)
    const gen = done.filter((c) => c.includes("generate-access-token"))
    expect(gen).toHaveLength(2)
    expect(gen[0]).toContain("--scopes write:repository,write:issue,read:user")
    expect(gen[0]).toContain(`exec ${CONTAINER_NAME} gitea admin user`)
    // The token is never a command argument.
    expect(done.join("\n")).not.toContain(TOKEN)
  })

  test("an output that is not a token is an error that does not show the output", async () => {
    await writeFile(join(dir, "state"), "running")
    await writeFile(join(dir, "badtoken"), "")
    const error = await run(Effect.flip(use((c) => c.issueToken)))
    expect(error).toMatchObject({ _tag: "LocalForgeContainerError", step: "token" })
    expect(error.reason).not.toContain("oops")
  })

  test("stop: stops a running container, and does nothing otherwise", async () => {
    await run(use((c) => c.stop))
    await writeFile(join(dir, "state"), "running")
    await run(use((c) => c.stop))
    expect(await run(use((c) => c.state))).toBe("stopped")
    expect((await calls()).filter((c) => c.startsWith("stop "))).toHaveLength(1)
  })

  test("no Docker engine: DockerUnavailable", async () => {
    await writeFile(join(dir, "down"), "")
    const error = await run(Effect.flip(use((c) => c.start)))
    expect(error._tag).toBe("DockerUnavailable")
  })

  test("no docker command: DockerUnavailable", async () => {
    const error = await run(Effect.flip(use((c) => c.state)), {
      docker: join(dir, "no-such-docker"),
    })
    expect(error._tag).toBe("DockerUnavailable")
  })
})

/** The real Docker engine and Gitea image. Skips where Docker does not answer (this CI). */
const dockerUp =
  Bun.which("docker") !== null &&
  Bun.spawnSync(["docker", "info"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0

describe.skipIf(!dockerUp)("GiteaLocalForgeContainerLive (real Docker)", () => {
  test(
    "start, issue a token that Gitea accepts, stop",
    async () => {
      const name = `agent-os-gitea-test-${Date.now()}`
      const port = 20000 + Math.floor(Math.random() * 20000)
      const realHealth = Layer.succeed(ForgeHealthCheck, {
        check: ({ url }) =>
          Effect.gen(function* () {
            const ok = yield* Effect.promise(() =>
              fetch(`${url}/api/v1/version`).then(
                (r) => r.ok,
                () => false,
              ),
            )
            return { reachable: ok, authenticated: false, checkedAt: yield* DateTime.now }
          }),
      })
      try {
        const result = await Effect.runPromise(
          Effect.gen(function* () {
            const c = yield* LocalForgeContainer
            const { url } = yield* c.start
            const { token } = yield* c.issueToken
            const login = yield* Effect.promise(() =>
              fetch(`${url}/api/v1/user`, {
                headers: { authorization: `token ${Redacted.value(token)}` },
              }).then((r) => r.json() as Promise<{ login: string }>),
            )
            yield* c.stop
            return { login: login.login, state: yield* c.state }
          }).pipe(
            Effect.provide(
              makeGiteaLocalForgeContainer({ name, port, readyTimeout: "120 seconds" }).pipe(
                Layer.provide([
                  realHealth,
                  BunServices.layer,
                  Layer.succeed(Home, {
                    root,
                    socketPath: "",
                    pidPath: "",
                    logPath: "",
                    projectsDir: "",
                    projectDir: () => "",
                  }),
                  Layer.succeed(DeviceGuard, {
                    state: Effect.succeed("ready" as const),
                    setup: () => Effect.void,
                    ensureReady: Effect.void,
                    allowWrite: () => Effect.void,
                    linkProject: () => Effect.succeed(""),
                    unlinkProject: () => Effect.void,
                  }),
                ]),
              ),
            ),
          ),
        )
        expect(result).toEqual({ login: "agent-os", state: "stopped" })
        // Every file Gitea made in the data folder belongs to this user (rootless image).
        const notOurs = Bun.spawnSync(["find", root, "!", "-user", String(process.getuid?.())])
        expect(notOurs.stdout.toString().trim()).toBe("")
      } catch (e) {
        // Show why Gitea did not start, then fail.
        console.error(Bun.spawnSync(["docker", "logs", "--tail", "60", name]).stderr.toString())
        console.error(Bun.spawnSync(["docker", "logs", "--tail", "60", name]).stdout.toString())
        throw e
      } finally {
        Bun.spawnSync(["docker", "rm", "--force", name], { stdout: "ignore", stderr: "ignore" })
      }
    },
    { timeout: 300_000 },
  )
})
