import { describe, expect, test } from "bun:test"
import {
  AgentName,
  type ComputerSetup,
  type SetupPartState,
  type SetupWork,
} from "@agent-os/domain"
import { agentOsSolvesTheProblem, setupProblemInWords } from "./computer-setup.ts"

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

  test("a start is named, and the user has nothing to do until Docker can wait for them", () => {
    const doing = (work: SetupWork): SetupPartState => ({ _tag: "InProgress", work })
    const starting = doing({ _tag: "Starting" })
    const waitsForDocker = doing({ _tag: "WaitingForDocker" })
    const showsItsTerms = doing({ _tag: "WaitingForUser", action: "AcceptTheDockerTerms" })
    expect(problemWith(starting, waitsForDocker)).toBe("Starting Docker Desktop")
    expect(problemWith(showsItsTerms, waitsForDocker)).toBe("Starting Docker Desktop")
    expect(problemWith(READY, starting)).toBe("Starting the forge")
    expect(agentOsSolvesTheProblem(setupWith(starting, waitsForDocker))).toBe(true)
    expect(agentOsSolvesTheProblem(setupWith(showsItsTerms, waitsForDocker))).toBe(false)
  })

  test("a failed start names the part that failed", () => {
    const failed: SetupPartState = { _tag: "Failed", reason: "no answer" }
    const stopped: SetupPartState = { _tag: "Stopped", canStart: true }
    expect(problemWith(failed, stopped)).toBe("Docker Desktop is not ready")
    expect(problemWith(READY, failed)).toBe("The forge is not ready")
    expect(agentOsSolvesTheProblem(setupWith(READY, failed))).toBe(false)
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
