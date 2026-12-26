import { describe, expect, test } from "bun:test"
import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { Redacted } from "effect"
import {
  choicesToInstall,
  dockerIsNeeded,
  forgeQuestionOf,
  installButtonLabel,
  phaseOfSetup,
} from "./setup-choices.ts"

const claude = AgentName.make("claude")
const codex = AgentName.make("codex")
const READY: SetupPartState = { _tag: "Ready" }
const MISSING: SetupPartState = { _tag: "Missing", canInstall: true }
const SIGNED_OUT: SetupPartState = { _tag: "SignedOut", canSignIn: true }
const STOPPED: SetupPartState = { _tag: "Stopped", canStart: true }
const MANAGED: ForgeTarget = { _tag: "Managed" }
const OWN_GITEA: ForgeTarget = {
  _tag: "External",
  url: "https://git.example.com",
  token: Redacted.make("t"),
}

const setupOf = (states: {
  git?: SetupPartState
  docker?: SetupPartState | "NotListed"
  forge?: SetupPartState
  claude?: SetupPartState
}): ComputerSetup => ({
  parts: [
    { name: "git", state: states.git ?? READY },
    ...(states.docker === "NotListed"
      ? []
      : [{ name: "docker" as const, state: states.docker ?? READY }]),
    { name: "forge", state: states.forge ?? READY },
  ],
  agents: [{ name: claude, state: states.claude ?? READY }],
})

const newComputer = setupOf({ docker: MISSING, forge: MISSING, claude: MISSING })

test("phaseOfSetup: choosing, then installing, then finished", () => {
  expect(phaseOfSetup(newComputer)).toBe("Choosing")
  const installing: SetupPartState = { _tag: "InProgress", work: { _tag: "Installing" } }
  expect(phaseOfSetup(setupOf({ docker: installing }))).toBe("Installing")
  expect(phaseOfSetup(setupOf({}))).toBe("Finished")
  expect(phaseOfSetup(setupOf({ claude: SIGNED_OUT }))).toBe("Choosing")
})

describe("forgeQuestionOf", () => {
  test("a connected forge that is only stopped needs no choice", () => {
    expect(forgeQuestionOf(newComputer)).toBe("WhichForge")
    expect(forgeQuestionOf(setupOf({ docker: STOPPED, forge: STOPPED }))).toBe("Nothing")
  })

  test("their own Gitea that refuses its token needs a new token", () => {
    const refused: SetupPartState = { _tag: "Failed", reason: "The forge refused the token." }
    expect(forgeQuestionOf(setupOf({ docker: "NotListed", forge: refused }))).toBe("NewToken")
  })
})

describe("dockerIsNeeded", () => {
  test("their own Gitea that connects does not need Docker, also after a reload of the page", () => {
    const connecting = setupOf({
      docker: MISSING,
      forge: { _tag: "InProgress", work: { _tag: "Starting" } },
    })
    expect(dockerIsNeeded(connecting, OWN_GITEA)).toBe(false)
    expect(dockerIsNeeded(connecting, MANAGED)).toBe(false)
  })

  test("a managed forge that waits for Docker needs it", () => {
    const waiting = setupOf({
      docker: MISSING,
      forge: { _tag: "InProgress", work: { _tag: "WaitingForDocker" } },
    })
    expect(dockerIsNeeded(waiting, MANAGED)).toBe(true)
  })
})

describe("choicesToInstall", () => {
  test("a new computer gets the forge and the chosen agents", () => {
    expect(choicesToInstall(newComputer, { forge: MANAGED, agents: [claude] })).toEqual({
      forge: MANAGED,
      agents: [claude],
    })
  })

  test("no agent, or an unfinished address, is not enough", () => {
    expect(choicesToInstall(newComputer, { forge: MANAGED, agents: [] })).toBeUndefined()
    expect(choicesToInstall(newComputer, { forge: undefined, agents: [claude] })).toBeUndefined()
  })

  test("a Docker that only the user can install blocks the managed forge, not their own Gitea", () => {
    const linux = setupOf({ docker: { _tag: "Missing", canInstall: false }, forge: MISSING })
    expect(choicesToInstall(linux, { forge: MANAGED, agents: [] })).toBeUndefined()
    expect(choicesToInstall(linux, { forge: OWN_GITEA, agents: [] })).toEqual({
      forge: OWN_GITEA,
      agents: [],
    })
    expect(dockerIsNeeded(linux, OWN_GITEA)).toBe(false)
  })

  test("a stopped Docker starts again with no forge choice", () => {
    const stopped = setupOf({ docker: STOPPED, forge: STOPPED })
    expect(choicesToInstall(stopped, { forge: MANAGED, agents: [] })).toEqual({ agents: [] })
  })
})

test("a login that only the user can make is no 'Sign in' button: Agent OS installs an agent", () => {
  const ownAgentIsSignedOut: ComputerSetup = {
    ...setupOf({}),
    agents: [
      { name: AgentName.make("my-agent"), state: { _tag: "SignedOut", canSignIn: false } },
      { name: claude, state: MISSING },
    ],
  }
  const choices = { forge: MANAGED, agents: [claude] }
  expect(installButtonLabel(ownAgentIsSignedOut, choices, "Docker Desktop")).toBe("Install")
  expect(choicesToInstall(ownAgentIsSignedOut, choices)).toEqual({ agents: [claude] })
})

test("installButtonLabel names what the button does", () => {
  const labelOf = (
    setup: ComputerSetup,
    forge: ForgeTarget = MANAGED,
    agents: ReadonlyArray<AgentName> = [claude],
  ) => installButtonLabel(setup, { forge, agents }, "Docker Desktop")
  expect(labelOf(newComputer)).toBe("Install")
  expect(labelOf(setupOf({ docker: STOPPED, forge: STOPPED }))).toBe("Start Docker Desktop")
  expect(labelOf(setupOf({ forge: STOPPED }))).toBe("Start the forge")
  const down: SetupPartState = { _tag: "Stopped", canStart: false }
  expect(labelOf(setupOf({ docker: "NotListed", forge: down }))).toBeUndefined()
  const dockerFailed = setupOf({ docker: { _tag: "Failed", reason: "no network" }, forge: MISSING })
  expect(labelOf(dockerFailed)).toBe("Try again")
  expect(labelOf(dockerFailed, OWN_GITEA)).toBe("Install")
  const signedOut = setupOf({ claude: SIGNED_OUT })
  expect(labelOf(signedOut)).toBe("Sign in")
  const codexIsMissing = {
    ...signedOut,
    agents: [...signedOut.agents, { name: codex, state: MISSING }],
  }
  expect(labelOf(codexIsMissing, MANAGED, [claude, codex])).toBe("Install")
  expect(labelOf(codexIsMissing, MANAGED, [claude])).toBe("Sign in")
})
