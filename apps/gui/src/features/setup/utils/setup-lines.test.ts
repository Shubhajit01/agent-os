import { describe, expect, test } from "bun:test"
import type { SetupPartState } from "@agent-os/domain"
import { statusOfSetupLine, userActionInWords } from "./setup-lines.ts"

describe("statusOfSetupLine", () => {
  test("says what Install will do, and what only the user can do", () => {
    const inWords = (state: SetupPartState) => statusOfSetupLine(state).words
    expect(inWords({ _tag: "Missing", canInstall: true })).toBe("Will be installed")
    expect(inWords({ _tag: "Stopped", canStart: true })).toBe("Will be started")
    expect(statusOfSetupLine({ _tag: "Missing", canInstall: false }).mark).toBe("NeedsTheUser")
    expect(statusOfSetupLine({ _tag: "Stopped", canStart: false }).mark).toBe("NeedsTheUser")
    expect(inWords({ _tag: "SignedOut", canSignIn: true })).toBe("Not signed in")
    expect(statusOfSetupLine({ _tag: "SignedOut", canSignIn: false }).mark).toBe("NeedsTheUser")
  })
})

test("userActionInWords names the window where the user must act", () => {
  const work = { _tag: "WaitingForUser", action: "FinishTheGitInstaller" } as const
  expect(userActionInWords({ _tag: "InProgress", work })).toContain("Apple")
  expect(userActionInWords({ _tag: "InProgress", work: { _tag: "Installing" } })).toBeUndefined()
  expect(userActionInWords({ _tag: "SignedOut", canSignIn: true })).toBeUndefined()
  expect(userActionInWords({ _tag: "SignedOut", canSignIn: false })).toContain("own program")
})
