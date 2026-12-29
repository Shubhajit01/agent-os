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

test("the first choice is an agent that the user has already; a signed-out one needs no install", () => {
  const failed: SetupPartState = { _tag: "Failed", reason: "not on the PATH" }
  expect(firstChoicesWith({ claude: MISSING, codex: failed })).toEqual(["codex"])
  const signedOut: SetupPartState = { _tag: "SignedOut" }
  expect(firstChoicesWith({ claude: MISSING, codex: signedOut })).toEqual([])
})

test("with no agent on the computer, the first choice is Claude Code", () => {
  expect(firstChoicesWith({ claude: MISSING, codex: MISSING })).toEqual(["claude"])
})
