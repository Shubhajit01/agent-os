import { describe, expect, test } from "bun:test"
import type { SetupPartState } from "@agent-os/domain"
import { downloadProgressOf, statusOfSetupLine, userActionInWords } from "./setup-lines.ts"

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

describe("downloadProgressOf", () => {
  test("a download with a known size has a bar and megabytes", () => {
    const work = {
      _tag: "Downloading",
      receivedBytes: 312_400_000,
      totalBytes: 640_000_000,
    } as const
    expect(downloadProgressOf({ _tag: "InProgress", work })?.words).toBe("312 of 640 MB")
  })

  test("a download with no known size, and other work, has no bar", () => {
    const work = { _tag: "Downloading", receivedBytes: 5 } as const
    expect(downloadProgressOf({ _tag: "InProgress", work })).toBeUndefined()
    expect(downloadProgressOf({ _tag: "Ready" })).toBeUndefined()
  })
})

test("userActionInWords names the window where the user must act", () => {
  const work = { _tag: "WaitingForUser", action: "FinishTheGitInstaller" } as const
  expect(userActionInWords({ _tag: "InProgress", work })).toContain("Apple")
  expect(userActionInWords({ _tag: "InProgress", work: { _tag: "Installing" } })).toBeUndefined()
  expect(userActionInWords({ _tag: "SignedOut", canSignIn: true })).toBeUndefined()
  expect(userActionInWords({ _tag: "SignedOut", canSignIn: false })).toContain("own program")
})
