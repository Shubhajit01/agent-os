import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, stat, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Layer } from "effect"
import { SetupDaemonFolder } from "../SetupDaemonFolder.ts"
import { SetupDaemonFolderLive } from "./SetupDaemonFolderLive.ts"

let tempFolder: string
beforeEach(async () => {
  tempFolder = await mkdtemp(join(tmpdir(), "agent-os-setup-folder-"))
})
afterEach(() => rm(tempFolder, { recursive: true, force: true }))

const withSetupDaemonFolder = <A, E>(
  use: (folder: SetupDaemonFolder["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(SetupDaemonFolder, use).pipe(
      Effect.provide(
        SetupDaemonFolderLive.pipe(
          Layer.provide(BunServices.layer),
          Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({ TMPDIR: tempFolder }))),
        ),
      ),
    ),
  )

describe("SetupDaemonFolderLive", () => {
  test("makes a private folder named for this user in TMPDIR, and accepts it the next time", async () => {
    const path = await withSetupDaemonFolder((folder) =>
      Effect.as(Effect.andThen(folder.prepare, folder.prepare), folder.path),
    )
    expect(path).toBe(join(tempFolder, `agent-os-setup-${process.getuid?.()}`))
    expect((await stat(path)).mode & 0o777).toBe(0o700)
  })

  test("a folder that others can read, or a link, is not private: the setup daemon does not start", async () => {
    const path = await withSetupDaemonFolder((folder) => Effect.succeed(folder.path))
    await mkdir(path)
    await chmod(path, 0o755)
    const openFolder = await withSetupDaemonFolder((folder) => Effect.flip(folder.prepare))
    await rm(path, { recursive: true })
    await mkdir(join(tempFolder, "elsewhere"), { mode: 0o700 })
    await symlink(join(tempFolder, "elsewhere"), path)
    const link = await withSetupDaemonFolder((folder) => Effect.flip(folder.prepare))
    expect([openFolder._tag, link._tag]).toEqual([
      "SetupDaemonFolderNotPrivate",
      "SetupDaemonFolderNotPrivate",
    ])
  })
})
