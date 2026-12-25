import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { GuiSetup } from "../GuiSetup.ts"
import { DeviceGuardLive, MARKER_FILE } from "./DeviceGuardLive.ts"
import { GuiSetupLive } from "./GuiSetupLive.ts"
import { HomeAt } from "./HomeLive.ts"

let parent: string
let home: string
beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "agent-os-gui-setup-"))
  home = join(parent, "home")
})
afterEach(() => rm(parent, { recursive: true, force: true }))

const withGuiSetup = <A, E>(use: (setup: GuiSetup["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.flatMap(GuiSetup, use).pipe(
      Effect.provide(
        GuiSetupLive.pipe(
          Layer.provide(DeviceGuardLive),
          Layer.provide(HomeAt(home)),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

describe("GuiSetupLive", () => {
  test("waits for consent; accept makes the home folder with consent from the GUI", async () => {
    const result = await withGuiSetup((setup) =>
      Effect.all({ before: setup.status, accepted: setup.accept, again: setup.accept }),
    )
    expect(result).toEqual({
      before: { _tag: "WaitingForConsent", home },
      accepted: { _tag: "Ready", home },
      again: { _tag: "Ready", home },
    })
    const marker = JSON.parse(await readFile(join(home, MARKER_FILE), "utf8"))
    expect(marker.consent).toMatchObject({ via: "gui", adoptExisting: false })
  })

  test("a folder that Agent OS did not make is HomeNotOurs, and accept leaves it as it is", async () => {
    await mkdir(home)
    await writeFile(join(home, "notes.txt"), "the user's file")
    const result = await withGuiSetup((setup) =>
      Effect.all({ status: setup.status, accept: Effect.flip(setup.accept) }),
    )
    expect(result.status).toEqual({ _tag: "HomeNotOurs", home })
    expect(result.accept._tag).toBe("HomeNotOurs")
    expect(await readFile(join(home, "notes.txt"), "utf8")).toBe("the user's file")
  })
})
