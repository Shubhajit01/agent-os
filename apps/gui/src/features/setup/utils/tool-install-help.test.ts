import { describe, expect, test } from "bun:test"
import { computerSystemOfUserAgent, dockerStartHelp, toolInstallHelp } from "./tool-install-help.ts"

describe("computerSystemOfUserAgent", () => {
  test("names macOS, Windows, and Linux for anything else", () => {
    expect(
      computerSystemOfUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit"),
    ).toBe("macOS")
    expect(computerSystemOfUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows")
    expect(computerSystemOfUserAgent("Mozilla/5.0 (X11; Linux x86_64)")).toBe("Linux")
  })
})

describe("toolInstallHelp", () => {
  test("every tool on every system links to an official https page", () => {
    for (const tool of ["git", "docker"] as const) {
      for (const system of ["macOS", "Windows", "Linux"] as const) {
        expect(toolInstallHelp(tool, system).officialPage.href).toStartWith("https://")
      }
    }
  })

  test("Docker on Linux gives the command that starts the engine", () => {
    expect(toolInstallHelp("docker", "Linux").command).toBe("sudo systemctl start docker")
    expect(dockerStartHelp("Linux")).toContain("sudo systemctl start docker")
    expect(dockerStartHelp("macOS")).toContain("Open Docker Desktop")
  })
})
