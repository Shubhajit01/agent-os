import { expect, test } from "bun:test"
import { AgentName, type SetupPartState } from "@agent-os/domain"
import { createRoot } from "solid-js"
import { createAgentChoice } from "./agent-choice.ts"

const MISSING: SetupPartState = { _tag: "Missing", canInstall: true }

const firstChoicesWith = (states: Record<string, SetupPartState>) =>
  createRoot((dispose) => {
    const agents = Object.entries(states).map(([name, state]) => ({
      name: AgentName.make(name),
      state,
    }))
    const chosen: ReadonlyArray<string> = createAgentChoice(() => ({
      parts: [],
      agents,
    })).chosenAgents()
    dispose()
    return chosen
  })

test("the first choice is an agent that the user has already", () => {
  const failed: SetupPartState = { _tag: "Failed", reason: "not on the PATH" }
  expect(firstChoicesWith({ claude: MISSING, codex: failed })).toEqual(["codex"])
  const signedOut: SetupPartState = { _tag: "SignedOut", canSignIn: true }
  expect(firstChoicesWith({ claude: MISSING, codex: signedOut })).toEqual(["codex"])
})

test("with no agent that Agent OS can make ready, the first choice is Claude Code", () => {
  expect(firstChoicesWith({ claude: MISSING, codex: MISSING })).toEqual(["claude"])
  const onlyTheUserCanSignIn: SetupPartState = { _tag: "SignedOut", canSignIn: false }
  expect(firstChoicesWith({ claude: MISSING, "my-agent": onlyTheUserCanSignIn })).toEqual([
    "claude",
  ])
})
