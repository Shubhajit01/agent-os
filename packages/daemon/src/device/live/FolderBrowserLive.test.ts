import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { FolderBrowser } from "../FolderBrowser.ts"
import { FolderBrowserLive } from "./FolderBrowserLive.ts"
import { HomeAt } from "./HomeLive.ts"

let userHome: string
beforeEach(async () => {
  userHome = await realpath(await mkdtemp(join(tmpdir(), "agent-os-folders-")))
  await mkdir(join(userHome, "code", "web-app", ".git"), { recursive: true })
  await mkdir(join(userHome, "code", "notes"), { recursive: true })
  await mkdir(join(userHome, "code", ".hidden"), { recursive: true })
  await writeFile(join(userHome, "code", "readme.txt"), "a file, not a folder")
})
afterEach(() => rm(userHome, { recursive: true, force: true }))

const listFolders = (path: string) =>
  Effect.runPromise(
    Effect.flatMap(FolderBrowser, (browser) => browser.listFolders(path)).pipe(
      Effect.provide(
        FolderBrowserLive.pipe(
          Layer.provide(HomeAt(join(userHome, ".agent-os"), userHome)),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

describe("FolderBrowserLive", () => {
  test("folders only, by name, no hidden ones; a folder with .git is a git repo", async () => {
    const code = join(userHome, "code")
    expect(await listFolders(code)).toEqual({
      path: code,
      isGitRepo: false,
      parent: userHome,
      folders: [
        { name: "notes", path: join(code, "notes"), isGitRepo: false },
        { name: "web-app", path: join(code, "web-app"), isGitRepo: true },
      ],
    })
  })

  test("a listed folder with .git says it is a git repo itself", async () => {
    expect((await listFolders(join(userHome, "code", "web-app"))).isGitRepo).toBe(true)
  })

  test("a folder inside a repo names the nearest repo above it", async () => {
    const inside = join(userHome, "code", "web-app", "src", "parts")
    await mkdir(inside, { recursive: true })
    expect((await listFolders(inside)).insideRepository).toBe(join(userHome, "code", "web-app"))
    expect((await listFolders(join(userHome, "code"))).insideRepository).toBeUndefined()
  })

  test("~ and a relative path start at the user's home folder", async () => {
    expect((await listFolders("~")).path).toBe(userHome)
    expect((await listFolders("~/code")).path).toBe(join(userHome, "code"))
    expect((await listFolders("code")).path).toBe(join(userHome, "code"))
  })

  test("the root of the file system has no parent", async () => {
    expect((await listFolders("/")).parent).toBeUndefined()
  })

  test("a path that is not a readable folder is FolderNotReadable", async () => {
    const missing = join(userHome, "gone")
    const result = await Effect.runPromise(
      Effect.flip(Effect.flatMap(FolderBrowser, (browser) => browser.listFolders(missing))).pipe(
        Effect.provide(
          FolderBrowserLive.pipe(
            Layer.provide(HomeAt(join(userHome, ".agent-os"), userHome)),
            Layer.provide(BunServices.layer),
          ),
        ),
      ),
    )
    expect(result).toMatchObject({ _tag: "FolderNotReadable", path: missing })
  })
})
