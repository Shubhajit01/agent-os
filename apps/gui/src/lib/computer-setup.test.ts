import { describe, expect, test } from "bun:test"
import {
  AgentName,
  type ComputerSetup,
  type SetupPartState,
  type SetupWork,
} from "@agent-os/domain"
import { agentOsSolvesTheProblem, setupProblemInWords } from "./computer-setup.ts"

const READY: SetupPartState = { _tag: "Ready" }

const setupWith = (forge: SetupPartState, claude: SetupPartState = READY): ComputerSetup => ({
  parts: [
    { name: "git", state: READY },
    { name: "forge", state: forge },
  ],
  agents: [{ name: AgentName.make("claude"), state: claude }],
})

const problemWith = (forge: SetupPartState) => setupProblemInWords(setupWith(forge))

describe("setupProblemInWords", () => {
  test("a ready computer has no problem", () => {
    expect(problemWith(READY)).toBeUndefined()
  })

  test("a stopped forge is named", () => {
    const stopped: SetupPartState = { _tag: "Stopped", canStart: true }
    expect(problemWith(stopped)).toBe("The forge does not answer")
  })

  test("a start is named, and Agent OS solves it", () => {
    const doing = (work: SetupWork): SetupPartState => ({ _tag: "InProgress", work })
    const starting = doing({ _tag: "Starting" })
    expect(problemWith(starting)).toBe("Starting the forge")
    expect(agentOsSolvesTheProblem(setupWith(starting))).toBe(true)
  })

  test("a failed start names the part that failed", () => {
    const failed: SetupPartState = { _tag: "Failed", reason: "no answer" }
    expect(problemWith(failed)).toBe("The forge is not ready")
    expect(agentOsSolvesTheProblem(setupWith(failed))).toBe(false)
  })

  test("an agent with no login is named", () => {
    const signedOut: SetupPartState = { _tag: "SignedOut", canSignIn: true }
    expect(setupProblemInWords(setupWith(READY, signedOut))).toBe("Claude Code is not signed in")
  })

  test("an install in progress is not a problem to solve, and a missing part is unfinished setup", () => {
    const installing: SetupPartState = { _tag: "InProgress", work: { _tag: "Installing" } }
    expect(problemWith(installing)).toBe("Setting up this computer")
    expect(problemWith({ _tag: "Missing", canInstall: true })).toBe("Setup is not finished")
  })
})
