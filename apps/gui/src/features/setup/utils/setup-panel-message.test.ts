import { expect, test } from "bun:test"
import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { panelMessageOfSetup } from "./setup-panel-message.ts"

const READY: SetupPartState = { _tag: "Ready" }
const MISSING: SetupPartState = { _tag: "Missing", canInstall: true }
const STOPPED: SetupPartState = { _tag: "Stopped", canStart: true }
const FAILED: SetupPartState = { _tag: "Failed", reason: "no network" }
const MANAGED: ForgeTarget = { _tag: "Managed" }

const titleFor = (
  states: { docker?: SetupPartState; forge?: SetupPartState; claude?: SetupPartState },
  forge: ForgeTarget | undefined = MANAGED,
) => {
  const setup: ComputerSetup = {
    parts: [
      { name: "git", state: READY },
      { name: "docker", state: states.docker ?? READY },
      { name: "forge", state: states.forge ?? READY },
    ],
    agents: [{ name: AgentName.make("claude"), state: states.claude ?? READY }],
  }
  return panelMessageOfSetup(setup, forge).title
}

test("the message follows the setup from the choices to the first project", () => {
  expect(titleFor({ docker: MISSING, forge: MISSING, claude: MISSING })).toBe(
    "Your agents work on this computer",
  )
  expect(titleFor({ docker: { _tag: "InProgress", work: { _tag: "Installing" } } })).toBe(
    "Next, add a project",
  )
  expect(titleFor({})).toBe("A plain folder works too")
})

test("a window that waits for the user comes before the rest of the install", () => {
  const terms = { _tag: "WaitingForUser", action: "AcceptTheDockerTerms" } as const
  expect(titleFor({ docker: { _tag: "InProgress", work: terms } })).toBe(
    "Look for the Docker window",
  )
  const signIn = { _tag: "WaitingForUser", action: "SignInInTheBrowser" } as const
  expect(titleFor({ claude: { _tag: "InProgress", work: signIn } })).toBe(
    "Look for the sign-in page",
  )
})

test("a failed part counts only when it is needed", () => {
  expect(titleFor({ docker: FAILED, forge: MISSING })).toBe("What is ready stays ready")
  const noAddressYet = panelMessageOfSetup(
    {
      parts: [
        { name: "docker", state: FAILED },
        { name: "forge", state: MISSING },
      ],
      agents: [],
    },
    undefined,
  )
  expect(noAddressYet.title).toBe("Your agents work on this computer")
})

test("their own Gitea that refuses its token: where to make a new one", () => {
  const tokenRefused: ComputerSetup = {
    parts: [
      { name: "git", state: READY },
      { name: "forge", state: { _tag: "Failed", reason: "The forge refused the token" } },
    ],
    agents: [{ name: AgentName.make("claude"), state: READY }],
  }
  expect(panelMessageOfSetup(tokenRefused, undefined).title).toBe("Your Gitea makes the token")
})

test("what stopped only has to start; what Agent OS cannot do says why", () => {
  expect(titleFor({ docker: STOPPED, forge: STOPPED })).toBe("Everything is installed")
  expect(titleFor({ claude: { _tag: "SignedOut", canSignIn: true } })).toBe(
    "Your agents use your own account",
  )
  expect(titleFor({ claude: { _tag: "SignedOut", canSignIn: false } })).toBe(
    "Your agents work on this computer",
  )
  expect(titleFor({ docker: { _tag: "Missing", canInstall: false }, forge: MISSING })).toBe(
    "Agent OS never asks for admin rights",
  )
  expect(titleFor({ forge: { _tag: "Stopped", canStart: false } })).toBe(
    "Your agents need your Gitea",
  )
})
