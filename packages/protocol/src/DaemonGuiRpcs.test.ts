import { describe, expect, test } from "bun:test"
import { DaemonGuiRpcs, DaemonRpcs } from "./index.ts"

const tagsOf = (group: { readonly requests: ReadonlyMap<string, unknown> }) => [
  ...group.requests.keys(),
]

describe("DaemonGuiRpcs", () => {
  test("the GUI never gets the forge token or the shutdown", () => {
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("task.gitCredential")
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("daemon.shutdown")
  })

  test("the GUI gets every other RPC of the API", () => {
    const keptForTheGui = tagsOf(DaemonRpcs).filter(
      (tag) => tag !== "task.gitCredential" && tag !== "daemon.shutdown",
    )
    expect(tagsOf(DaemonGuiRpcs)).toEqual(expect.arrayContaining(keptForTheGui))
  })
})
