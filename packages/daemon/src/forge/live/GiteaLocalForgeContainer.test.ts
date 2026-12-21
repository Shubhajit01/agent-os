import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option, Redacted, Schedule } from "effect"
import { FetchHttpClient } from "effect/http"
import { DeviceGuard, Home, WriteOutsideAllowed } from "../../device/index.ts"
import { ForgeApi, type PullRequestFactsFromForge } from "../ForgeApi.ts"
import { ForgeConnectionStore } from "../ForgeConnectionStore.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { LocalForgeContainer } from "../LocalForgeContainer.ts"
import { GiteaForgeApiLive } from "./GiteaForgeApiLive.ts"
import {
  CONTAINER_NAME,
  GITEA_IMAGE,
  type GiteaContainerOptions,
  makeGiteaLocalForgeContainer,
} from "./GiteaLocalForgeContainerLive.ts"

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
    Effect.zipWith(
      Effect.promise(() => readFile(join(dir, "state"), "utf8")),
      DateTime.now,
      (s, checkedAt) => ({ reachable: s.trim() === "running", authenticated: false, checkedAt }),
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
            }),
            Layer.succeed(DeviceGuard, {
              state: Effect.succeed("ready" as const),
              setup: () => Effect.void,
              ensureReady: Effect.void,
              allowWrite: (path) =>
                path.startsWith(`${root}/`)
                  ? Effect.void
                  : Effect.fail(new WriteOutsideAllowed({ path })),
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
            readyTimeout: "200 millis",
          }).pipe(
            Layer.provide([
              neverReady,
              BunServices.layer,
              Layer.succeed(Home, {
                root,
                socketPath: "",
                pidPath: "",
                logPath: "",
              }),
              Layer.succeed(DeviceGuard, {
                state: Effect.succeed("ready" as const),
                setup: () => Effect.void,
                ensureReady: Effect.void,
                allowWrite: () => Effect.void,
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
    expect(gen[0]).toContain("--scopes write:repository,read:user")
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

/** Runs git in `cwd`; the token goes in an `Authorization` header from the environment only. */
const gitWithToken = (cwd: string, token: string, ...args: Array<string>) => {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: token ${token}`,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  })
  if (result.exitCode !== 0) throw new Error(`git ${args[0]}: ${result.stderr.toString()}`)
  return result.stdout.toString().trim()
}

const commitAndPush = (cwd: string, token: string, file: string, branch: string) => {
  Bun.spawnSync(["sh", "-c", `echo ${file} > ${file}`], { cwd })
  gitWithToken(cwd, token, "add", file)
  gitWithToken(cwd, token, "commit", "-m", `feat: add ${file}`)
  gitWithToken(cwd, token, "push", "origin", branch)
  return gitWithToken(cwd, token, "rev-parse", "HEAD")
}

/**
 * Makes the repo `agent-os/app` with a token of its own that may create repos
 * (`write:user`), because the token of `issueToken` has only `write:repository`.
 */
const createRepoAsAdmin = async (containerName: string, url: string) => {
  const made = Bun.spawnSync([
    "docker",
    "exec",
    containerName,
    "gitea",
    "admin",
    "user",
    "generate-access-token",
    "--username",
    "agent-os",
    "--token-name",
    "test-repo-maker",
    "--scopes",
    "write:user,write:repository",
    "--raw",
  ])
  const adminToken = made.stdout.toString().trim()
  const response = await fetch(`${url}/api/v1/user/repos`, {
    method: "POST",
    headers: { authorization: `token ${adminToken}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "app", private: true, default_branch: "main" }),
  })
  if (!response.ok) throw new Error(`create repo: HTTP ${response.status}`)
  const repo = (await response.json()) as { clone_url: string }
  return { ref: { owner: "agent-os", name: "app" }, cloneUrl: repo.clone_url }
}

/**
 * The PR calls of `GiteaForgeApiLive` against a real Gitea: a branch with a slash in its name,
 * open, find, behind the base, rebase on the forge, squash merge with branch delete.
 */
const checkPullRequestCalls = (
  containerName: string,
  url: string,
  token: Redacted.Redacted<string>,
) =>
  Effect.gen(function* () {
    const api = yield* ForgeApi
    const forgeRepo = yield* Effect.promise(() => createRepoAsAdmin(containerName, url))
    const repo = forgeRepo.ref
    const work = yield* Effect.promise(() => mkdtemp(join(tmpdir(), "agent-os-pr-")))
    const secret = Redacted.value(token)
    gitWithToken(work, secret, "init", "-q", "-b", "main")
    gitWithToken(work, secret, "remote", "add", "origin", forgeRepo.cloneUrl)
    commitAndPush(work, secret, "a.txt", "main")
    const branch = "agent-os/tsk_1"
    gitWithToken(work, secret, "checkout", "-q", "-b", branch)
    const taskHead = commitAndPush(work, secret, "b.txt", branch)
    gitWithToken(work, secret, "checkout", "-q", "main")
    commitAndPush(work, secret, "c.txt", "main")

    // Gitea allows PRs only once it has seen the first push (the repo is no longer empty).
    yield* api.getRepo(repo).pipe(
      Effect.repeat({
        until: (found) => Option.isSome(found) && !found.value.empty,
        schedule: Schedule.spaced("500 millis"),
      }),
      Effect.timeout("30 seconds"),
    )
    const before = yield* api.findPullRequestByBranch(repo, { base: "main", branch })
    const text = { title: "feat: add b", body: "did it" }
    const opened = yield* api.openPullRequest(repo, { base: "main", branch, text })
    const found = yield* api.findPullRequestByBranch(repo, { base: "main", branch })
    const pullRequest = { number: opened.number, branch }
    const readUntil = (done: (facts: PullRequestFactsFromForge) => boolean) =>
      api
        .readPullRequestFacts(repo, pullRequest)
        .pipe(
          Effect.repeat({ until: done, schedule: Schedule.spaced("500 millis") }),
          Effect.timeout("30 seconds"),
        )
    const behind = yield* readUntil((facts) => facts.mergesWithoutConflict)
    yield* api.rebasePullRequestBranchOnBase(repo, opened.number)
    const rebased = yield* readUntil(
      (facts) => !facts.behindBaseBranch && facts.mergesWithoutConflict,
    )
    yield* api.squashMergePullRequest(repo, {
      number: opened.number,
      expectedHead: rebased.pullRequestHead,
      text,
    })
    const merged = yield* readUntil((facts) => facts.state === "merged")
    return { before, opened, found, taskHead, behind, rebased, merged }
  }).pipe(
    Effect.provide(
      GiteaForgeApiLive.pipe(
        Layer.provide([
          FetchHttpClient.layer,
          Layer.succeed(ForgeConnectionStore)({
            get: Effect.succeedSome({
              connection: {
                provider: "gitea" as const,
                mode: "managed" as const,
                url,
                user: "agent-os",
                connectedAt: DateTime.makeUnsafe("2026-12-21T00:00:00Z"),
              },
              token,
            }),
            save: () => Effect.void,
            remove: Effect.void,
          }),
        ]),
      ),
    ),
  )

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
            const pullRequestCalls = yield* checkPullRequestCalls(name, url, token)
            yield* c.stop
            return { login: login.login, state: yield* c.state, pullRequestCalls }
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
                  }),
                  Layer.succeed(DeviceGuard, {
                    state: Effect.succeed("ready" as const),
                    setup: () => Effect.void,
                    ensureReady: Effect.void,
                    allowWrite: () => Effect.void,
                  }),
                ]),
              ),
            ),
          ),
        )
        expect(result).toMatchObject({ login: "agent-os", state: "stopped" })
        const calls = result.pullRequestCalls
        expect(calls.before).toEqual(Option.none())
        expect(calls.found).toEqual(Option.some(calls.opened))
        expect(calls.behind).toMatchObject({
          state: "open",
          pullRequestHead: calls.taskHead,
          branchHead: calls.taskHead,
          behindBaseBranch: true,
          requiredChecks: [],
          latestReviews: [],
        })
        expect(calls.rebased.pullRequestHead).not.toBe(calls.taskHead)
        expect(calls.merged.state).toBe("merged")
        expect(calls.merged.mergeCommit).toBeDefined()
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
