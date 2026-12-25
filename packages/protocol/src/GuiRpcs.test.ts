import { describe, expect, test } from "bun:test"
import { DaemonGuiRpcs, DaemonServedRpcs } from "./index.ts"

const tagsOf = (group: { readonly requests: ReadonlyMap<string, unknown> }) => [
  ...group.requests.keys(),
]

describe("DaemonGuiRpcs", () => {
  test("the GUI never gets the forge token or the shutdown", () => {
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("task.gitCredential")
    expect(tagsOf(DaemonGuiRpcs)).not.toContain("daemon.shutdown")
  })

  test("the GUI gets every other RPC the daemon serves", () => {
    const keptForTheGui = tagsOf(DaemonServedRpcs).filter(
      (tag) => tag !== "task.gitCredential" && tag !== "daemon.shutdown",
    )
    expect(tagsOf(DaemonGuiRpcs)).toEqual(expect.arrayContaining(keptForTheGui))
  })
})
