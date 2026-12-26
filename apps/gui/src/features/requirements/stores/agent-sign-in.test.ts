import { expect, test } from "bun:test"
import type { SetupPartState } from "@agent-os/domain"
import { signInProgressOf } from "./agent-sign-in.ts"

const READY: SetupPartState = { _tag: "Ready" }
const PAGE_IS_OPEN: SetupPartState = {
  _tag: "InProgress",
  work: { _tag: "WaitingForUser", action: "SignInInTheBrowser" },
}

test("a sign-in goes from the press to the open page, then ends with the daemon's answer", () => {
  const waiting = { _tag: "WaitingForTheAnswer" } as const
  expect(signInProgressOf({ _tag: "NothingAsked" }, PAGE_IS_OPEN)._tag).toBe("WaitingForThePress")
  expect(signInProgressOf(waiting, undefined)._tag).toBe("OpeningThePage")
  expect(signInProgressOf(waiting, PAGE_IS_OPEN)._tag).toBe("WaitingForTheBrowser")
  expect(signInProgressOf({ _tag: "SignedIn" }, PAGE_IS_OPEN)._tag).toBe("SignedIn")
})

test("an agent that says it is ready does not end the sign-in", () => {
  expect(signInProgressOf({ _tag: "WaitingForTheAnswer" }, READY)._tag).toBe("OpeningThePage")
  const failed = { _tag: "Failed", reason: "the window was closed" } as const
  expect(signInProgressOf(failed, READY)).toEqual(failed)
})
