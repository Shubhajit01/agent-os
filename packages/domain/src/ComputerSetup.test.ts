import { describe, expect, test } from "bun:test"
import { AgentName } from "./Agent.ts"
import {
  type ComputerSetup,
  computerIsReady,
  type SetupPartState,
  setupIsInProgress,
} from "./ComputerSetup.ts"

const ready: SetupPartState = { _tag: "Ready" }
const failed: SetupPartState = { _tag: "Failed", reason: "no network" }
const missing: SetupPartState = { _tag: "Missing", canInstall: true }
const installing: SetupPartState = { _tag: "InProgress", work: { _tag: "Installing" } }

const computerWith = (states: {
  docker: SetupPartState
  claude: SetupPartState
  codex: SetupPartState
}): ComputerSetup => ({
  parts: [
    { name: "git", state: ready },
    { name: "docker", state: states.docker },
  ],
  agents: [
    { name: AgentName.make("claude"), state: states.claude },
    { name: AgentName.make("codex"), state: states.codex },
  ],
})

describe("ComputerSetup", () => {
  test("a computer is ready when every part and at least one agent are ready", () => {
    expect(computerIsReady(computerWith({ docker: ready, claude: ready, codex: missing }))).toBe(
      true,
    )
    expect(computerIsReady(computerWith({ docker: ready, claude: ready, codex: failed }))).toBe(
      true,
    )
    expect(computerIsReady(computerWith({ docker: ready, claude: failed, codex: missing }))).toBe(
      false,
    )
    expect(computerIsReady(computerWith({ docker: failed, claude: ready, codex: ready }))).toBe(
      false,
    )
  })

  test("an agent with no login does not make the computer ready", () => {
    const signedOut: SetupPartState = { _tag: "SignedOut", canSignIn: true }
    expect(
      computerIsReady(computerWith({ docker: ready, claude: signedOut, codex: missing })),
    ).toBe(false)
  })

  test("setup is in progress while one part or one agent installs", () => {
    expect(
      setupIsInProgress(computerWith({ docker: installing, claude: ready, codex: ready })),
    ).toBe(true)
    expect(
      setupIsInProgress(computerWith({ docker: ready, claude: installing, codex: ready })),
    ).toBe(true)
    expect(setupIsInProgress(computerWith({ docker: ready, claude: ready, codex: failed }))).toBe(
      false,
    )
  })
})
