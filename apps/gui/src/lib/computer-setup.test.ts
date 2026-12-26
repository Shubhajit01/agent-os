import { describe, expect, test } from "bun:test"
import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import { setupProblemInWords } from "./computer-setup.ts"

const READY: SetupPartState = { _tag: "Ready" }

const setupWith = (
  docker: SetupPartState,
  forge: SetupPartState,
  claude: SetupPartState = READY,
): ComputerSetup => ({
  parts: [
    { name: "git", state: READY },
    { name: "docker", state: docker },
    { name: "forge", state: forge },
  ],
  agents: [{ name: AgentName.make("claude"), state: claude }],
})

const problemWith = (docker: SetupPartState, forge: SetupPartState) =>
  setupProblemInWords(setupWith(docker, forge), "Docker Desktop")

describe("setupProblemInWords", () => {
  test("a ready computer has no problem", () => {
    expect(problemWith(READY, READY)).toBeUndefined()
  })

  test("a stopped Docker comes before the forge that it stops", () => {
    const stopped: SetupPartState = { _tag: "Stopped", canStart: true }
    expect(problemWith(stopped, stopped)).toBe("Docker Desktop is not running")
    expect(problemWith(READY, stopped)).toBe("The forge does not answer")
  })

  test("an agent with no login is named", () => {
    const signedOut: SetupPartState = { _tag: "SignedOut", canSignIn: true }
    expect(setupProblemInWords(setupWith(READY, READY, signedOut))).toBe(
      "Claude Code is not signed in",
    )
  })

  test("an install in progress is not a problem to solve, and a missing part is unfinished setup", () => {
    const installing: SetupPartState = { _tag: "InProgress", work: { _tag: "Installing" } }
    expect(problemWith(installing, READY)).toBe("Setting up this computer")
    expect(problemWith({ _tag: "Missing", canInstall: true }, READY)).toBe("Setup is not finished")
  })
})
