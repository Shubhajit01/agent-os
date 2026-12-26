import { describe, expect, test } from "bun:test"
import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { countSetupSteps, statusOfAgentsStep } from "./setup-steps.ts"

const READY: SetupPartState = { _tag: "Ready" }
const MISSING: SetupPartState = { _tag: "Missing", canInstall: true }
const INSTALLING: SetupPartState = { _tag: "InProgress", work: { _tag: "Installing" } }
const FAILED: SetupPartState = { _tag: "Failed", reason: "no network" }
const MANAGED: ForgeTarget = { _tag: "Managed" }

const agentsWith = (claude: SetupPartState, codex: SetupPartState): ComputerSetup["agents"] => [
  { name: AgentName.make("claude"), state: claude },
  { name: AgentName.make("codex"), state: codex },
]

const setupWith = (
  states: { docker: SetupPartState; forge: SetupPartState },
  agents: ComputerSetup["agents"],
): ComputerSetup => ({
  parts: [
    { name: "git", state: READY },
    { name: "docker", state: states.docker },
    { name: "forge", state: states.forge },
  ],
  agents,
})

describe("countSetupSteps", () => {
  test("all coding agents are one step, and one ready agent makes it ready", () => {
    const newComputer = setupWith({ docker: MISSING, forge: MISSING }, agentsWith(MISSING, MISSING))
    expect(countSetupSteps(newComputer, MANAGED)).toEqual({ ready: 1, total: 4 })
    const readyComputer = setupWith({ docker: READY, forge: READY }, agentsWith(READY, FAILED))
    expect(countSetupSteps(readyComputer, MANAGED)).toEqual({ ready: 4, total: 4 })
  })

  test("Docker does not count while the user gives their own Gitea", () => {
    const newComputer = setupWith({ docker: MISSING, forge: MISSING }, agentsWith(READY, MISSING))
    expect(countSetupSteps(newComputer, undefined)).toEqual({ ready: 2, total: 3 })
  })
})

describe("statusOfAgentsStep", () => {
  test("names the agents only when all are ready, because the open step lists them", () => {
    expect(statusOfAgentsStep(agentsWith(READY, READY))).toEqual({
      mark: "Ready",
      words: "Claude Code, Codex",
    })
    expect(statusOfAgentsStep(agentsWith(READY, FAILED))).toEqual({ mark: "Ready", words: "" })
  })

  test("works while one agent installs, and fails only when no agent can be used", () => {
    expect(statusOfAgentsStep(agentsWith(READY, INSTALLING)).mark).toBe("Working")
    expect(statusOfAgentsStep(agentsWith(FAILED, MISSING)).mark).toBe("Failed")
    expect(statusOfAgentsStep(agentsWith(MISSING, MISSING)).mark).toBe("ToDo")
  })
})
