import { expect, test } from "bun:test"
import type { SetupPartState } from "@agent-os/domain"
import { type AgentSignInState, signInStateAfterSetupChange } from "./agent-sign-in.ts"

const READY: SetupPartState = { _tag: "Ready" }
const SIGNED_OUT: SetupPartState = { _tag: "SignedOut", canSignIn: true }
const FAILED: SetupPartState = { _tag: "Failed", reason: "the window was closed" }
const CHECKING: SetupPartState = { _tag: "InProgress", work: { _tag: "Checking" } }
const BROWSER_IS_OPEN: SetupPartState = {
  _tag: "InProgress",
  work: { _tag: "WaitingForUser", action: "SignInInTheBrowser" },
}

const afterThePress = (...setupChanges: ReadonlyArray<SetupPartState>) =>
  setupChanges.reduce<AgentSignInState>(signInStateAfterSetupChange, { _tag: "AskingTheDaemon" })
    ._tag

test("a sign-in goes from the press to the browser, then ends", () => {
  expect(afterThePress(CHECKING)).toBe("StartingTheSignIn")
  expect(afterThePress(CHECKING, BROWSER_IS_OPEN)).toBe("WaitingForTheBrowser")
  expect(afterThePress(CHECKING, BROWSER_IS_OPEN, READY)).toBe("SignedIn")
  expect(afterThePress(CHECKING, BROWSER_IS_OPEN, FAILED)).toBe("Failed")
  expect(afterThePress(CHECKING, BROWSER_IS_OPEN, SIGNED_OUT)).toBe("WaitingForThePress")
})

test("a login made in a terminal needs no browser", () => {
  expect(afterThePress(CHECKING, READY)).toBe("SignedIn")
})

test("what an older look says does not end a sign-in that did not start", () => {
  expect(afterThePress(READY)).toBe("AskingTheDaemon")
  expect(afterThePress(FAILED)).toBe("AskingTheDaemon")
  expect(signInStateAfterSetupChange({ _tag: "WaitingForThePress" }, READY)._tag).toBe(
    "WaitingForThePress",
  )
})
