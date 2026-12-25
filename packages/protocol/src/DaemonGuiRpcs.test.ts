import { describe, expect, test } from "bun:test"
import { DaemonGuiRpcs, DaemonRpcs, rpcsTheGuiNeverGets } from "./index.ts"

const tagsOf = (group: { readonly requests: ReadonlyMap<string, unknown> }) => [
  ...group.requests.keys(),
]

describe("DaemonGuiRpcs", () => {
  test("the GUI never gets the forge token, the shutdown or the sign-in link", () => {
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("task.gitCredential")
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("daemon.shutdown")
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("gui.createSignInLink")
  })

  test("the GUI gets every other RPC of the API", () => {
    const neverForTheGui: ReadonlyArray<string> = rpcsTheGuiNeverGets
    const keptForTheGui = tagsOf(DaemonRpcs).filter((tag) => !neverForTheGui.includes(tag))
    expect(tagsOf(DaemonGuiRpcs)).toEqual(expect.arrayContaining(keptForTheGui))
  })
})
