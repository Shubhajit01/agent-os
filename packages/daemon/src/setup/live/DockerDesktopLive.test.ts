import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SetupWork } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Fiber, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { ToolProbe } from "../../lifecycle/index.ts"
import { DockerDesktop } from "../DockerDesktop.ts"
import { type DockerDesktopOptions, makeDockerDesktop } from "./DockerDesktopLive.ts"

let parent: string
let commands: string
let applications: string
let home: string

const command = async (name: string, body: string) => {
  const file = join(commands, name)
  await writeFile(file, `#!/bin/sh\necho "${name} $*" >> "${parent}/log"\n${body}\n`)
  await chmod(file, 0o755)
}

/** Fake macOS commands: the engine answers after Docker Desktop was opened. */
beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "agent-os-docker-desktop-"))
  commands = join(parent, "commands")
  applications = join(parent, "Applications")
  home = join(parent, "home")
  await mkdir(commands)
  await mkdir(applications)
  await writeFile(join(parent, "log"), "")
  await command("docker", `[ -f "${parent}/engine-runs" ]`)
  await command("open", `touch "${parent}/engine-runs"`)
  await command(
    "hdiutil",
    'if [ "$1" = attach ]; then mkdir -p "$6/Docker.app" && echo app > "$6/Docker.app/program"; fi',
  )
  await command("ditto", 'cp -R "$1" "$2"')
  await command("codesign", "exit 0")
})
afterEach(() => rm(parent, { recursive: true, force: true }))

const commandsThatRan = async () => (await readFile(join(parent, "log"), "utf8")).trim().split("\n")

const FIVE_MEGABYTES = new Uint8Array(5_000_000)

const downloadOf = (body: Uint8Array<ArrayBuffer>, status = 200) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(body, {
            status,
            headers: { "content-length": String(FIVE_MEGABYTES.byteLength) },
          }),
        ),
      ),
    ),
  )

const withDockerDesktop = <A, E>(
  use: (docker: DockerDesktop["Service"]) => Effect.Effect<A, E>,
  options: DockerDesktopOptions & { download?: Layer.Layer<HttpClient.HttpClient> } = {},
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup({ via: "flag", at: yield* DateTime.now, adoptExisting: false })
      return yield* Effect.flatMap(DockerDesktop, use).pipe(
        Effect.provide(
          makeDockerDesktop({
            system: "macOS",
            applicationsFolder: applications,
            searchPath: `${commands}:${process.env.PATH ?? ""}`,
            timeBetweenChecks: "10 millis",
            usualStartTime: "20 millis",
            longestStartTime: "250 millis",
            ...options,
          }),
        ),
      )
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          DeviceGuardLive,
          options.download ?? downloadOf(FIVE_MEGABYTES),
          Layer.succeed(ToolProbe, {
            find: (name) => Effect.succeed({ name, path: undefined, version: undefined }),
          }),
        ).pipe(Layer.provideMerge(HomeAt(home)), Layer.provideMerge(BunServices.layer)),
      ),
    ),
  )

const installAndCollectWork = (docker: DockerDesktop["Service"]) =>
  Effect.gen(function* () {
    const shown: Array<SetupWork> = []
    yield* docker.installAndStart((work) => Effect.sync(() => void shown.push(work)))
    return shown
  })

const reasonOfFailure = (docker: DockerDesktop["Service"]) =>
  Effect.map(Effect.flip(docker.installAndStart(() => Effect.void)), ({ reason }) => reason)

describe("DockerDesktopLive", () => {
  test("downloads, checks and copies Docker Desktop, opens it, and waits for its engine", async () => {
    const { before, shown, after } = await withDockerDesktop((docker) =>
      Effect.gen(function* () {
        const before = yield* docker.state
        const shown = yield* installAndCollectWork(docker)
        return { before, shown, after: yield* docker.state }
      }),
    )
    expect(before).toEqual({ _tag: "Missing", canInstall: true })
    expect(after).toEqual({ _tag: "Ready" })
    expect(shown[0]).toEqual({ _tag: "Downloading", receivedBytes: 0, totalBytes: 5_000_000 })
    expect(shown.map((work) => work._tag).filter((tag, i, all) => tag !== all[i - 1])).toEqual([
      "Downloading",
      "Installing",
      "WaitingForUser",
    ])
    expect(await readdir(applications)).toEqual(["Docker.app"])
    expect(await readdir(home)).not.toContain("docker-download")
    const ran = await commandsThatRan()
    expect(ran.find((line) => line.startsWith("codesign"))).toContain('"9BNSXJN65R"')
    expect(ran.some((line) => line.startsWith("hdiutil detach"))).toBe(true)
  })

  test("an app that Docker did not sign never gets into Applications", async () => {
    await command("codesign", 'echo "does not satisfy its designated requirement" >&2; exit 3')
    expect(await withDockerDesktop(reasonOfFailure)).toBe(
      "The downloaded app is not from Docker: does not satisfy its designated requirement",
    )
    expect(await readdir(applications)).toEqual([])
    expect((await commandsThatRan()).some((line) => line.startsWith("open"))).toBe(false)
  })

  test("a refused download says so and leaves nothing", async () => {
    const reason = await withDockerDesktop(reasonOfFailure, {
      download: downloadOf(new Uint8Array(), 503),
    })
    expect(reason).toStartWith("Could not download Docker Desktop: ")
    expect(await readdir(home)).not.toContain("docker-download")
  })

  test("a stop during the copy leaves no half app, and the next install works", async () => {
    await command("ditto", `cp -R "$1" "$2"; touch "${parent}/copying"; exec sleep 5`)
    const waitForTheCopy = Effect.promise(async () => {
      while (!(await Bun.file(join(parent, "copying")).exists())) await Bun.sleep(5)
    })
    await withDockerDesktop((docker) =>
      Effect.gen(function* () {
        const installing = yield* Effect.forkChild(docker.installAndStart(() => Effect.void))
        yield* waitForTheCopy
        yield* Fiber.interrupt(installing)
      }),
    )
    expect(await readdir(applications)).toEqual([])
    await command("ditto", 'cp -R "$1" "$2"')
    await withDockerDesktop(installAndCollectWork)
    expect(await readdir(applications)).toEqual(["Docker.app"])
  })

  test("a disk image that a crash left open is closed before the new download", async () => {
    await withDockerDesktop(installAndCollectWork)
    const diskImageCommands = (await commandsThatRan())
      .filter((line) => line.startsWith("hdiutil"))
      .map((line) => line.split(" ")[1])
    expect(diskImageCommands).toEqual(["detach", "attach", "detach"])
  })

  test("an installed Docker Desktop is only started; a long start says that it can wait for the user", async () => {
    await mkdir(join(applications, "Docker.app"))
    await command("open", "exit 0")
    const { before, shown, reason } = await withDockerDesktop((docker) =>
      Effect.gen(function* () {
        const before = yield* docker.state
        const shown: Array<SetupWork> = []
        const failed = yield* Effect.flip(
          docker.installAndStart((work) => Effect.sync(() => void shown.push(work))),
        )
        return { before, shown, reason: failed.reason }
      }),
    )
    expect(before).toEqual({ _tag: "Stopped", canStart: true })
    expect(shown).toEqual([
      { _tag: "Starting" },
      { _tag: "WaitingForUser", action: "AcceptTheDockerTerms" },
    ])
    expect(reason).toBe("Docker Desktop did not start. Look for a question in its window.")
    expect((await commandsThatRan()).some((line) => line.startsWith("hdiutil"))).toBe(false)
  })

  test("startInstalled opens an installed Docker behind the other windows, again when the first open did nothing", async () => {
    await mkdir(join(applications, "Docker.app"))
    await command(
      "open",
      `[ -f "${parent}/opened-once" ] && touch "${parent}/engine-runs"; touch "${parent}/opened-once"`,
    )
    await withDockerDesktop((docker) => docker.startInstalled(() => Effect.void), {
      longestStartTime: "5 seconds",
    })
    const opens = (await commandsThatRan()).filter((line) => line.startsWith("open"))
    expect(opens.length).toBeGreaterThanOrEqual(2)
    expect(new Set(opens)).toEqual(new Set([`open -g -a ${join(applications, "Docker.app")}`]))
  })

  test("startInstalled never installs Docker", async () => {
    const { reason } = await withDockerDesktop((docker) =>
      Effect.flip(docker.startInstalled(() => Effect.void)),
    )
    expect(reason).toBe("Docker is not installed.")
    expect(await readdir(applications)).toEqual([])
  })

  test("on Linux the user installs and starts Docker", async () => {
    const { state, reason } = await withDockerDesktop(
      (docker) => Effect.all({ state: docker.state, reason: reasonOfFailure(docker) }),
      { system: "Linux" },
    )
    expect(state).toEqual({ _tag: "Missing", canInstall: false })
    expect(reason).toBe("Install Docker Engine with the package manager of this computer.")
  })
})
