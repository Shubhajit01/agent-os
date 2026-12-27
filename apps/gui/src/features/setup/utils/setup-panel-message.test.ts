import { expect, test } from "bun:test"
import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import { panelMessageOfSetup } from "./setup-panel-message.ts"

const READY: SetupPartState = { _tag: "Ready" }
const MISSING: SetupPartState = { _tag: "Missing", canInstall: true }
const STOPPED: SetupPartState = { _tag: "Stopped", canStart: true }
const FAILED: SetupPartState = { _tag: "Failed", reason: "no network" }

const titleFor = (states: {
  git?: SetupPartState
  forge?: SetupPartState
  claude?: SetupPartState
}) => {
  const setup: ComputerSetup = {
    parts: [
      { name: "git", state: states.git ?? READY },
      { name: "forge", state: states.forge ?? READY },
    ],
    agents: [{ name: AgentName.make("claude"), state: states.claude ?? READY }],
  }
  return panelMessageOfSetup(setup).title
}

test("the message follows the setup from the choices to the first project", () => {
  expect(titleFor({ forge: MISSING, claude: MISSING })).toBe("Your agents work on this computer")
  expect(titleFor({ forge: { _tag: "InProgress", work: { _tag: "Installing" } } })).toBe(
    "Next, add a project",
  )
  expect(titleFor({})).toBe("A plain folder works too")
})

test("a window that waits for the user comes before the rest of the install", () => {
  const gitWindow = { _tag: "WaitingForUser", action: "FinishTheGitInstaller" } as const
  expect(titleFor({ git: { _tag: "InProgress", work: gitWindow } })).toBe(
    "Look for the window from Apple",
  )
  const signIn = { _tag: "WaitingForUser", action: "SignInInTheBrowser" } as const
  expect(titleFor({ claude: { _tag: "InProgress", work: signIn } })).toBe(
    "Look for the sign-in page",
  )
})

test("a failed part triggers try again", () => {
  expect(titleFor({ forge: FAILED })).toBe("What is ready stays ready")
})

test("their own Gitea that refuses its token: where to make a new one", () => {
  const tokenRefused: ComputerSetup = {
    parts: [
      { name: "git", state: READY },
      { name: "forge", state: { _tag: "Failed", reason: "The forge refused the token" } },
    ],
    agents: [{ name: AgentName.make("claude"), state: READY }],
    forgeMode: "external",
  }
  expect(panelMessageOfSetup(tokenRefused).title).toBe("Your Gitea makes the token")
})

test("what stopped only has to start; what Agent OS cannot do says why", () => {
  expect(titleFor({ forge: STOPPED })).toBe("Everything is installed")
  expect(titleFor({ claude: { _tag: "SignedOut", canSignIn: true } })).toBe(
    "Your agents use your own account",
  )
  expect(titleFor({ claude: { _tag: "SignedOut", canSignIn: false } })).toBe(
    "Your agents work on this computer",
  )
  expect(titleFor({ git: { _tag: "Missing", canInstall: false }, forge: MISSING })).toBe(
    "Agent OS never asks for admin rights",
  )
  expect(titleFor({ forge: { _tag: "Stopped", canStart: false } })).toBe(
    "Your agents need your Gitea",
  )
})
