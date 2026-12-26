import { describe, expect, test } from "bun:test"
import {
  DaemonGuiRpcs,
  DaemonRpcs,
  rpcsTheGuiNeverGets,
  SetupDaemonGuiServedRpcs,
} from "./index.ts"

const tagsOf = (group: { readonly requests: ReadonlyMap<string, unknown> }) => [
  ...group.requests.keys(),
]

describe("DaemonGuiRpcs", () => {
  test("the GUI never gets the forge token or the sign-in link", () => {
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("task.gitCredential")
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("gui.createSignInLink")
  })

  test("the GUI can stop the daemon", () => {
    expect(tagsOf(DaemonGuiRpcs)).toContain("daemon.shutdown")
  })

  test("the GUI gets every other RPC of the API", () => {
    const neverForTheGui: ReadonlyArray<string> = rpcsTheGuiNeverGets
    const keptForTheGui = tagsOf(DaemonRpcs).filter((tag) => !neverForTheGui.includes(tag))
    expect(tagsOf(DaemonGuiRpcs)).toEqual(expect.arrayContaining(keptForTheGui))
  })
})

describe("SetupDaemonGuiServedRpcs", () => {
  test("a setup daemon gives the GUI only setup and the tool check: no stop, token or sign-in link", () => {
    const neverForTheGui: ReadonlyArray<string> = rpcsTheGuiNeverGets
    const tags = tagsOf(SetupDaemonGuiServedRpcs)
    expect(tags.filter((tag) => neverForTheGui.includes(tag))).toEqual([])
    expect(tags.sort()).toEqual(["daemon.doctor", "setup.accept", "setup.status"])
  })
})
