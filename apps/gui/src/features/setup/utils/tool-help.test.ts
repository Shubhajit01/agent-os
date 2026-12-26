import { describe, expect, test } from "bun:test"
import { helpForForge, helpForTool } from "./tool-help.ts"

test("only the user can start their own Gitea", () => {
  expect(helpForForge({ _tag: "Stopped", canStart: false })?.steps).toContain("Start it")
  expect(helpForForge({ _tag: "Stopped", canStart: true })).toBeUndefined()
})

describe("helpForTool", () => {
  test("a tool that Agent OS cannot install has an official https page", () => {
    for (const tool of ["git", "docker"] as const) {
      for (const system of ["Windows", "Linux"] as const) {
        const help = helpForTool(tool, { _tag: "Missing", canInstall: false }, system)
        expect(help?.officialPage?.href).toStartWith("https://")
      }
    }
  })

  test("a stopped Docker Engine on Linux gets the command that starts it", () => {
    const help = helpForTool("docker", { _tag: "Stopped", canStart: false }, "Linux")
    expect(help?.command).toBe("sudo systemctl start docker")
  })

  test("what Agent OS does itself needs no help", () => {
    expect(helpForTool("docker", { _tag: "Missing", canInstall: true }, "macOS")).toBeUndefined()
    expect(helpForTool("git", { _tag: "Ready" }, "Linux")).toBeUndefined()
  })
})
