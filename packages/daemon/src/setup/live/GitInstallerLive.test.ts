import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SetupWork } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { ToolProbe } from "../../lifecycle/index.ts"
import { GitInstaller } from "../GitInstaller.ts"
import { type GitInstallerOptions, makeGitInstaller } from "./GitInstallerLive.ts"

let folder: string
let installedMark: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "agent-os-git-installer-"))
  installedMark = join(folder, "git-is-installed")
  const xcodeSelect = join(folder, "xcode-select")
  await writeFile(xcodeSelect, `#!/bin/sh\n[ "$1" = --install ] && touch "${installedMark}"\n`)
  await chmod(xcodeSelect, 0o755)
})
afterAll(() => rm(folder, { recursive: true, force: true }))

const toolsWithGitAfterTheInstall = Layer.succeed(ToolProbe, {
  find: (name) =>
    Effect.promise(async () =>
      (await Bun.file(installedMark).exists())
        ? { name, path: "/usr/bin/git", version: "2.50.1" }
        : { name, path: undefined, version: undefined },
    ),
})

const withGitInstaller = <A, E>(
  options: GitInstallerOptions & { tools?: typeof toolsWithGitAfterTheInstall },
  use: (git: GitInstaller["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(GitInstaller, use).pipe(
      Effect.provide(
        makeGitInstaller({
          xcodeSelect: join(folder, "xcode-select"),
          timeBetweenChecks: "10 millis",
          ...options,
        }).pipe(Layer.provide([options.tools ?? toolsWithGitAfterTheInstall, BunServices.layer])),
      ),
    ),
  )

describe("GitInstallerLive", () => {
  test("on Linux the user installs git", async () => {
    const { state, failed } = await withGitInstaller({ system: "Linux" }, (git) =>
      Effect.all({ state: git.state, failed: Effect.flip(git.install(() => Effect.void)) }),
    )
    expect(state).toEqual({ _tag: "Missing", canInstall: false })
    expect(failed.reason).toBe("Install git with the package manager of this computer.")
  })

  test("a git that does not run is missing: macOS has a git command that only opens the installer", async () => {
    const tools = Layer.succeed(ToolProbe, {
      find: (name) => Effect.succeed({ name, path: "/usr/bin/git", version: undefined }),
    })
    const state = await withGitInstaller({ system: "macOS", tools }, (git) => git.state)
    expect(state).toEqual({ _tag: "Missing", canInstall: true })
  })

  test("on macOS it opens Apple's installer and waits until git is there", async () => {
    const { before, shown, after } = await withGitInstaller({ system: "macOS" }, (git) =>
      Effect.gen(function* () {
        const before = yield* git.state
        const shown: Array<SetupWork> = []
        yield* git.install((work) => Effect.sync(() => void shown.push(work)))
        return { before, shown, after: yield* git.state }
      }),
    )
    expect(before).toEqual({ _tag: "Missing", canInstall: true })
    expect(shown).toEqual([{ _tag: "WaitingForUser", action: "FinishTheGitInstaller" }])
    expect(after).toEqual({ _tag: "Ready" })
  })
})
